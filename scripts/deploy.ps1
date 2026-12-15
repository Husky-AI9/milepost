# Milepost: log in, test, build, deploy and install, in one go.
# Easiest: double-click DEPLOY.cmd in the app folder. Or from PowerShell in the app folder:
#   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Site your-site.atlassian.net
# DEMO-SITE.cmd runs it with -DemoSite: deploy to production and install on your Forge demo site
# (`forge site provision`; demo sites include Rovo, and judges test on the same kind of site).
# It asks only for what it can't know: your site, and (first time) your Atlassian email and API token
# for `forge login`, which you type into Forge's own prompt. Nothing here stores or prints the token.
# Optional: a .env file (see .env.example) can supply FORGE_SITE, FORGE_ENV and INSTALL_CONFLUENCE.
param(
  [string]$Site = '',
  [string]$Environment = '',
  [switch]$DemoSite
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
if ($DemoSite) {
  # The demo site is found (or provisioned) by Forge after the deploy.
  $Site = 'your Forge demo site'
  if (-not $Environment) { $Environment = 'production' }
} else {
  if (-not $Site) { $Site = $env:FORGE_SITE }
  while (-not $Site -or $Site -like 'your-site*') {
    $Site = Read-Host "Your Atlassian site (for example mycompany.atlassian.net)"
  }
  $Site = $Site.Trim() -replace '^https?://', '' -replace '/.*$', ''
  if ($Site -notmatch '\.') { $Site = "$Site.atlassian.net" }
  if (-not $Environment) { $Environment = if ($env:FORGE_ENV) { $env:FORGE_ENV } else { 'development' } }
}
Write-Host "Site: $Site   Environment: $Environment"

# ---------------------------------------------------------------- tools
# The Forge CLI can be left half-updated (an npm update that didn't finish), and then it won't
# start. These two functions check that it starts and, if not, reinstall it cleanly.
function ForgeStarts {
  cmd /c "forge --version >nul 2>&1"
  return ($LASTEXITCODE -eq 0)
}
function RepairForge {
  Write-Host "The Forge CLI is installed but won't start (usually an update that didn't finish). Reinstalling it; this takes a minute or two..." -ForegroundColor Yellow
  npm uninstall -g '@forge/cli'
  $globalRoot = (npm root -g | Select-Object -First 1)
  if ($globalRoot) {
    $left = Join-Path $globalRoot.Trim() '@forge\cli'
    if (Test-Path $left) { cmd /c "rmdir /s /q `"$left`"" }
  }
  npm install -g '@forge/cli@latest'
  if (ForgeStarts) { return }
  # The newest release itself may be faulty: step back through the few releases before it.
  Write-Host "The newest Forge CLI still doesn't start. Trying the releases before it..." -ForegroundColor Yellow
  $all = @()
  try { $all = (((npm view '@forge/cli' versions --json) -join "`n") | ConvertFrom-Json) } catch { $all = @() }
  $stable = @($all | ForEach-Object { $_ } | Where-Object { $_ -match '^\d+\.\d+\.\d+$' })
  if ($stable.Count -lt 2) { return }
  $first = [Math]::Max(0, $stable.Count - 5)
  for ($i = $stable.Count - 2; $i -ge $first; $i--) {
    $try = $stable[$i]
    Write-Host "Installing @forge/cli $try..."
    npm install -g "@forge/cli@$try"
    if (ForgeStarts) { Write-Host "Forge CLI $try works; using it." -ForegroundColor Green; return }
  }
}
Step "Checking Node and the Forge CLI"
$nodeHelp = "Install the Node.js LTS from https://nodejs.org/en/download (choose the Windows Installer .msi), then double-click DEPLOY.cmd again."
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js is not installed. $nodeHelp" }
# The Forge CLI accepts Node ^22.23.4, ^24.22.1 or >=26.12.1 (it refuses e.g. 26.2.0).
$nodeVersion = (node -v).Trim()
$v = @($nodeVersion.TrimStart('v').Split('.') | Select-Object -First 3 | ForEach-Object { [int]($_ -replace '[^0-9].*$', '') })
function AtLeast($a, $b) {
  for ($i = 0; $i -lt 3; $i++) {
    if ($a[$i] -gt $b[$i]) { return $true }
    if ($a[$i] -lt $b[$i]) { return $false }
  }
  return $true
}
$nodeOk = ($v[0] -eq 22 -and (AtLeast $v @(22, 23, 4))) -or ($v[0] -eq 24 -and (AtLeast $v @(24, 22, 1))) -or (AtLeast $v @(26, 12, 1))
if (-not $nodeOk) {
  # Say which node.exe was found: a version manager (nvm, Volta, fnm) can shadow the one the installer updated.
  $nodePath = (Get-Command node).Source
  $hint = $nodeHelp
  if (Get-Command nvm -ErrorAction SilentlyContinue) { $hint = "Your Node comes from nvm: run 'nvm install 26.14.0' and then 'nvm use 26.14.0' in a terminal, then double-click DEPLOY.cmd again." }
  elseif (Get-Command volta -ErrorAction SilentlyContinue) { $hint = "Your Node comes from Volta: run 'volta install node@26' in a terminal, then double-click DEPLOY.cmd again." }
  elseif (Get-Command fnm -ErrorAction SilentlyContinue) { $hint = "Your Node comes from fnm: run 'fnm install 26' and 'fnm default 26' in a terminal, then double-click DEPLOY.cmd again." }
  Fail "The Forge CLI needs Node.js 22.23.4+, 24.22.1+ or 26.12.1+, and this computer has $nodeVersion at $nodePath. $hint"
}
if (-not (Get-Command forge -ErrorAction SilentlyContinue)) {
  Write-Host "Installing the Forge CLI..."
  npm install -g @forge/cli@latest
  if ($LASTEXITCODE -ne 0) { Fail "Could not install @forge/cli." }
}
# The CLI is not updated on every run: an update that stops half-way leaves it unable to start.
# It is reinstalled only when it doesn't start.
if (-not (ForgeStarts)) { RepairForge }
forge --version
if ($LASTEXITCODE -ne 0) { Fail "The Forge CLI didn't start, even after reinstalling it (see the message above). Close any other terminal windows that are running forge, then double-click this file again." }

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
# Lint's output is captured so the script can tell real errors from an approval request. A scope
# change makes a "major version", which Forge won't deploy until it is approved.
$lintLog = Join-Path (Get-Location).Path 'lint-result.txt'
cmd /c "forge lint > `"$lintLog`" 2>&1"
$lintExit = $LASTEXITCODE
$lintText = ''
if (Test-Path $lintLog) { $lintText = (Get-Content $lintLog -Raw -Encoding UTF8) }
if (-not $lintText) { $lintText = '' }
Write-Host $lintText
$lintErrors = [regex]::Match($lintText, '(\d+) errors?')
if ($lintExit -ne 0) {
  if ((-not $lintErrors.Success) -or ([int]$lintErrors.Groups[1].Value -gt 0)) { Fail "forge lint reported errors (see above)." }
}
$approve = @()
if ($lintText -match 'MAJOR_VERSION_RULE') {
  Write-Host ""
  Write-Host "This deploy changes the app's permissions, so Forge counts it as a major version." -ForegroundColor Yellow
  Write-Host "Sites that already have the app keep the old version until an admin accepts the update;" -ForegroundColor Yellow
  Write-Host "this script updates your own site below. New installs get the new version." -ForegroundColor Yellow
  $answer = Read-Host "Deploy it as a major version? (y/n)"
  if ($answer -notmatch '^(y|yes)$') { Fail "Stopped: the major version was not approved. Nothing was deployed." }
  $approve = @('--approve', 'MAJOR_VERSION_RULE')
}

Step "Deploying to $Environment"
# Uploads sometimes drop mid-way (ECONNRESET); try up to three times before giving up.
$deployed = $false
for ($attempt = 1; ($attempt -le 3) -and (-not $deployed); $attempt++) {
  if ($attempt -gt 1) {
    Write-Host "The upload failed, which is usually a dropped connection. Trying again in 15 seconds (attempt $attempt of 3)..." -ForegroundColor Yellow
    Start-Sleep -Seconds 15
    $env:NODE_OPTIONS = '--dns-result-order=ipv4first'
  }
  forge deploy -e $Environment @approve
  if ($LASTEXITCODE -eq 0) { $deployed = $true }
}
if (-not $deployed) { Fail "forge deploy failed three times. Check your connection (VPN, proxy or firewall), then run the script again." }

# ---------------------------------------------------------------- install or upgrade
$confluence = 'skipped'
if ($DemoSite) {
  Step "Finding your Forge demo site (Forge creates one if you don't have one yet; this can take a few minutes)"
  forge site provision
  if ($LASTEXITCODE -ne 0) {
    Fail "Forge couldn't provision a demo site (the pool may be full). Milepost is deployed to $Environment; try DEMO-SITE.cmd again later."
  }
  # Ask again without prompts, to note the site's address in deploy-result.txt. (Windows PowerShell
  # turns a native command's stderr into errors under 'Stop', so relax that for this one line.)
  $provisionText = ''
  $previousPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $provisionText = (forge site provision --non-interactive 2>&1 | Out-String) } catch { $provisionText = '' }
  $ErrorActionPreference = $previousPreference
  $found = [regex]::Match($provisionText, '([a-z0-9][a-z0-9-]*\.(atlassian\.net|jira-dev\.com|atlassian-dev\.net))')
  if ($found.Success) { $Site = $found.Groups[1].Value }

  Step "Installing into Jira on $Site (confirm the scopes if Forge asks)"
  forge install --demo-site --product jira -e $Environment
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Install didn't go through; trying an upgrade of an existing install..."
    forge install --upgrade --demo-site --product jira -e $Environment
    if ($LASTEXITCODE -ne 0) { Fail "Installing into Jira on the demo site failed." }
  }
  if ($env:INSTALL_CONFLUENCE -ne 'false') {
    Step "Installing into Confluence on $Site"
    forge install --demo-site --product confluence -e $Environment
    if ($LASTEXITCODE -ne 0) {
      forge install --upgrade --demo-site --product confluence -e $Environment
    }
    $confluence = if ($LASTEXITCODE -eq 0) { 'installed' } else { 'failed' }
    if ($confluence -eq 'failed') { Write-Host "Confluence install failed (optional). Jira is installed." -ForegroundColor Yellow }
  }
} else {
  Step "Installing into Jira on $Site (confirm the scopes if Forge asks)"
  forge install --site $Site --product jira -e $Environment
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Install didn't go through; trying an upgrade of an existing install..."
    forge install --upgrade --site $Site --product jira -e $Environment
    if ($LASTEXITCODE -ne 0) { Fail "Installing into Jira failed." }
  }
  if ($env:INSTALL_CONFLUENCE -ne 'false') {
    Step "Installing into Confluence on $Site (optional)"
    forge install --site $Site --product confluence -e $Environment
    if ($LASTEXITCODE -ne 0) {
      forge install --upgrade --site $Site --product confluence -e $Environment
    }
    $confluence = if ($LASTEXITCODE -eq 0) { 'installed' } else { 'failed' }
    if ($confluence -eq 'failed') { Write-Host "Confluence install failed (optional). Jira is installed." -ForegroundColor Yellow }
  }
}

# ---------------------------------------------------------------- done
$appId = ([regex]::Match((Get-Content 'manifest.yml' -Raw), 'ecosystem::app/([0-9a-f-]{36})')).Groups[1].Value
# A small, secret-free record of the result (Claude reads this to carry on from here).
Set-Content -Path 'deploy-result.txt' -Value "status=ok`nsite=$Site`nenvironment=$Environment`ndemoSite=$($DemoSite.IsPresent)`nappId=$appId`nconfluence=$confluence`nat=$((Get-Date).ToString('s'))"
Write-Host ""
Write-Host "Done. Milepost is deployed to $Environment and installed on $Site." -ForegroundColor Green
Write-Host ""
Write-Host "Next (Claude can do these in the browser):"
Write-Host "  1. Seed the demo:  Jira > Settings (gear) > Apps > Milepost setup > Seed demo"
Write-Host "  2. Open it:        Jira > Apps > Milepost"
Write-Host "  3. Teamwork Graph: admin.atlassian.com > Apps > Sites > $Site > Connected apps > Milepost > Connections > Connect"
Write-Host "  4. MCP clients:    https://mcp.atlassian.com/forge/$appId"
Write-Host "  5. Judges' link:   https://developer.atlassian.com/console/myapps/ > Milepost > Distribution > Share"
