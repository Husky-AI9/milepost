# Milepost: log in, test, build, deploy and install, in one go.
# Easiest: double-click DEPLOY.cmd in the app folder. Or from PowerShell in the app folder:
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Site your-site.atlassian.net
# It asks only for what it can't know: your site, and (first time) your Atlassian email and API token
# for `forge login`, which you type into Forge's own prompt. Nothing here stores or prints the token.
# Optional: a .env file (see .env.example) can supply FORGE_SITE, FORGE_ENV and INSTALL_CONFLUENCE.
param(
  [string]$Site = '',
  [string]$Environment = ''
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Step($text) { Write-Host ""; Write-Host "==> $text" -ForegroundColor Cyan }
function Fail($text) {
  Write-Host ""
  Write-Host "ERROR: $text" -ForegroundColor Red
  Set-Content -Path 'deploy-result.txt' -Value "status=failed`nstep=$text`nat=$((Get-Date).ToString('s'))"
  exit 1
}
# Native commands are called directly (not inside helper functions or pipes) so their prompts stay
# interactive and $LASTEXITCODE is theirs.

# ---------------------------------------------------------------- settings
if (Test-Path '.env') {
  Get-Content '.env' | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
      $i = $line.IndexOf('=')
      $name = $line.Substring(0, $i).Trim()
      $value = $line.Substring($i + 1).Trim().Trim('"').Trim("'")
      if ($value) { Set-Item -Path "Env:$name" -Value $value }
    }
  }
}
if (-not $Site) { $Site = $env:FORGE_SITE }
while (-not $Site -or $Site -like 'your-site*') {
  $Site = Read-Host "Your Atlassian site (for example mycompany.atlassian.net)"
}
$Site = $Site.Trim() -replace '^https?://', '' -replace '/.*$', ''
if ($Site -notmatch '\.') { $Site = "$Site.atlassian.net" }
if (-not $Environment) { $Environment = if ($env:FORGE_ENV) { $env:FORGE_ENV } else { 'development' } }
Write-Host "Site: $Site   Environment: $Environment"

# ---------------------------------------------------------------- tools
Step "Checking Node and the Forge CLI"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js 22 or newer is required: https://nodejs.org (install the LTS, then run this again)." }
$major = [int]((node -v).TrimStart('v').Split('.')[0])
if ($major -lt 22) { Fail "Node.js 22 or newer is required (found $(node -v)). Install the LTS from https://nodejs.org." }
if (-not (Get-Command forge -ErrorAction SilentlyContinue)) {
  Write-Host "Installing the Forge CLI..."
  npm install -g @forge/cli@latest
  if ($LASTEXITCODE -ne 0) { Fail "Could not install @forge/cli." }
}
forge --version

Step "Checking your Forge login"
$loggedIn = $false
if ($env:FORGE_EMAIL -and $env:FORGE_API_TOKEN) { $loggedIn = $true }
else {
  forge whoami
  if ($LASTEXITCODE -eq 0) { $loggedIn = $true }
}
if (-not $loggedIn) {
  Write-Host "Not logged in yet. Forge will ask for your Atlassian email and an API token." -ForegroundColor Yellow
  Write-Host "Create a token at https://id.atlassian.com/manage-profile/security/api-tokens (it is typed into Forge's prompt, not into this script)." -ForegroundColor Yellow
  forge login
  if ($LASTEXITCODE -ne 0) { Fail "forge login failed." }
}

# ---------------------------------------------------------------- install, pin, test, build
Step "Installing dependencies"
npm install
if ($LASTEXITCODE -ne 0) {
  Write-Host "Retrying with --legacy-peer-deps (React peer version mismatch)..."
  npm install --legacy-peer-deps
  if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }
}

Step "Pinning dependency versions"
npm run pin
if ($LASTEXITCODE -ne 0) { Fail "Dependency check failed (see above)." }

Step "Running tests"
npm test
if ($LASTEXITCODE -ne 0) { Fail "Unit tests failed; not deploying." }
npm run smoke
if ($LASTEXITCODE -ne 0) { Fail "Smoke test failed; not deploying." }

Step "Building the chart frame"
npm run build
if ($LASTEXITCODE -ne 0) { Fail "Building static/milepost-frame/frame.js failed." }
$frame = 'static/milepost-frame/frame.js'
if (-not (Test-Path $frame) -or (Get-Item $frame).Length -lt 5000) { Fail "$frame is missing or empty." }
if (Select-String -Path $frame -Pattern '__mpBridge' -SimpleMatch -Quiet) { Fail "$frame was built against the test bridge stub. Run 'npm run build' again." }

# ---------------------------------------------------------------- register (first run only)
if ((Get-Content 'manifest.yml' -Raw) -match 'ecosystem::app/00000000-0000-0000-0000-000000000000') {
  Step "Registering the app as 'Milepost' (first run only; accept the developer terms if Forge asks)"
  forge register Milepost
  if ($LASTEXITCODE -ne 0) { Fail "forge register failed." }
}
if ((Get-Content 'manifest.yml' -Raw) -match 'YOUR-GITHUB-USER') {
  Write-Host "Note: the Teamwork Graph connector icons still point at YOUR-GITHUB-USER (manifest.yml)." -ForegroundColor Yellow
}

# ---------------------------------------------------------------- lint + deploy
Step "Linting"
forge lint
if ($LASTEXITCODE -ne 0) { Fail "forge lint reported errors (see above)." }

Step "Deploying to $Environment"
forge deploy -e $Environment
if ($LASTEXITCODE -ne 0) { Fail "forge deploy failed." }

# ---------------------------------------------------------------- install or upgrade
Step "Installing into Jira on $Site (confirm the scopes if Forge asks)"
forge install --site $Site --product jira -e $Environment
if ($LASTEXITCODE -ne 0) {
  Write-Host "Install didn't go through; trying an upgrade of an existing install..."
  forge install --upgrade --site $Site --product jira -e $Environment
  if ($LASTEXITCODE -ne 0) { Fail "Installing into Jira failed." }
}
$confluence = 'skipped'
if ($env:INSTALL_CONFLUENCE -ne 'false') {
  Step "Installing into Confluence on $Site (optional)"
  forge install --site $Site --product confluence -e $Environment
  if ($LASTEXITCODE -ne 0) {
    forge install --upgrade --site $Site --product confluence -e $Environment
  }
  $confluence = if ($LASTEXITCODE -eq 0) { 'installed' } else { 'failed' }
  if ($confluence -eq 'failed') { Write-Host "Confluence install failed (optional). Jira is installed." -ForegroundColor Yellow }
}

# ---------------------------------------------------------------- done
$appId = ([regex]::Match((Get-Content 'manifest.yml' -Raw), 'ecosystem::app/([0-9a-f-]{36})')).Groups[1].Value
# A small, secret-free record of the result (Claude reads this to carry on from here).
Set-Content -Path 'deploy-result.txt' -Value "status=ok`nsite=$Site`nenvironment=$Environment`nappId=$appId`nconfluence=$confluence`nat=$((Get-Date).ToString('s'))"
Write-Host ""
Write-Host "Done. Milepost is deployed to $Environment and installed on $Site." -ForegroundColor Green
Write-Host ""
Write-Host "Next (Claude can do these in the browser):"
Write-Host "  1. Seed the demo:  Jira > Settings (gear) > Apps > Milepost setup > Seed demo"
Write-Host "  2. Open it:        Jira > Apps > Milepost"
Write-Host "  3. Teamwork Graph: admin.atlassian.com > Apps > Sites > $Site > Connected apps > Milepost > Connections > Connect"
Write-Host "  4. MCP clients:    https://mcp.atlassian.com/forge/$appId"
Write-Host "  5. Judges' link:   https://developer.atlassian.com/console/myapps/ > Milepost > Distribution > Share"
