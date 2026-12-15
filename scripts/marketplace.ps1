# Milepost for Jira, the Marketplace edition: build it next to this app folder, register it as its
# own Forge app (first run only), deploy it to production and install it on your Forge demo site.
# Easiest: double-click MARKETPLACE.cmd in the app folder.
#
# Why a separate app: an app that is submitted to the Marketplace can no longer be shared with an
# installation link, and the Codegeist judges need Milepost's link. This folder (the Codegeist app)
# is not changed. The edition is Jira only, with read-only Jira scopes and no demo seed.
#
# It asks only for what it can't know: Forge's own prompts when it registers the app, and, if you
# are not logged in, your Atlassian email and API token typed into Forge's prompt. Nothing here
# stores or prints the token.
param(
  [string]$Target = '',
  [switch]$NoInstall
)

$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot
if (-not $Target) { $Target = Join-Path (Split-Path -Parent $App) 'milepost-for-jira' }
$Result = Join-Path $App 'marketplace-result.txt'
$Placeholder = '00000000-0000-0000-0000-000000000000'
Set-Location $App

function Step($text) { Write-Host ""; Write-Host "==> $text" -ForegroundColor Cyan }
function Fail($text) {
  Write-Host ""
  Write-Host "ERROR: $text" -ForegroundColor Red
  Set-Content -Path $Result -Value "status=failed`nstep=$text`nat=$((Get-Date).ToString('s'))"
  exit 1
}
function WriteText($path, $text) {
  # UTF-8 without a byte order mark (Windows PowerShell's Set-Content adds one).
  [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding $false))
}
# Native commands are called directly (not inside helper functions or pipes) so their prompts stay
# interactive and $LASTEXITCODE is theirs.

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
$nodeHelp = "Install the Node.js LTS from https://nodejs.org/en/download, then double-click MARKETPLACE.cmd again."
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js is not installed. $nodeHelp" }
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
if (-not $nodeOk) { Fail "The Forge CLI needs Node.js 22.23.4+, 24.22.1+ or 26.12.1+, and this computer has $nodeVersion. $nodeHelp" }
if (-not (Get-Command forge -ErrorAction SilentlyContinue)) {
  Write-Host "Installing the Forge CLI..."
  npm install -g @forge/cli@latest
  if ($LASTEXITCODE -ne 0) { Fail "Could not install @forge/cli." }
}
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

# ---------------------------------------------------------------- tests in the source
Step "Running the tests (both editions)"
npm test
if ($LASTEXITCODE -ne 0) { Fail "Unit tests failed; nothing was built." }
npm run smoke
if ($LASTEXITCODE -ne 0) { Fail "Smoke test failed; nothing was built." }
npm run smoke:jira
if ($LASTEXITCODE -ne 0) { Fail "Jira edition smoke test failed; nothing was built." }

# ---------------------------------------------------------------- write the edition
Step "Writing Milepost for Jira to $Target"
$keepId = $null
$targetManifest = Join-Path $Target 'manifest.yml'
if (Test-Path $targetManifest) {
  $m = [regex]::Match((Get-Content $targetManifest -Raw -Encoding UTF8), 'ari:cloud:ecosystem::app/([0-9a-f-]{36})')
  if ($m.Success -and $m.Groups[1].Value -ne $Placeholder) { $keepId = $m.Groups[1].Value }
}
New-Item -ItemType Directory -Force -Path $Target | Out-Null
foreach ($d in @('src', 'static', 'test', 'scripts')) {
  $to = Join-Path $Target $d
  if (Test-Path $to) { Remove-Item $to -Recurse -Force }
  Copy-Item (Join-Path $App $d) $to -Recurse -Force
}
foreach ($f in @('package.json', 'package-lock.json', 'PRIVACY.md')) {
  if (Test-Path (Join-Path $App $f)) { Copy-Item (Join-Path $App $f) (Join-Path $Target $f) -Force }
}
$manifest = Get-Content (Join-Path $App 'editions\jira\manifest.yml') -Raw -Encoding UTF8
if ($keepId) { $manifest = $manifest.Replace("ecosystem::app/$Placeholder", "ecosystem::app/$keepId") }
WriteText $targetManifest $manifest
$editionFile = Join-Path $Target 'src\edition.js'
$edition = Get-Content $editionFile -Raw -Encoding UTF8
if ($edition -notmatch "export const EDITION = 'full';") { Fail "src\edition.js doesn't have the line the script expects." }
WriteText $editionFile ($edition -replace "export const EDITION = 'full';", "export const EDITION = 'jira';")
if ($keepId) { Write-Host "Keeping the registered app id $keepId." } else { Write-Host "New app: it is registered below." }

Set-Location $Target

# ---------------------------------------------------------------- install, test, build
Step "Installing dependencies"
npm install
if ($LASTEXITCODE -ne 0) {
  Write-Host "Retrying with --legacy-peer-deps (React peer version mismatch)..."
  npm install --legacy-peer-deps
  if ($LASTEXITCODE -ne 0) { Fail "npm install failed in $Target." }
}
npm run pin
if ($LASTEXITCODE -ne 0) { Fail "Dependency check failed (see above)." }
npm run smoke
if ($LASTEXITCODE -ne 0) { Fail "The built edition's smoke test failed; not deploying." }

Step "Building the chart frame"
npm run build
if ($LASTEXITCODE -ne 0) { Fail "Building static/milepost-frame/frame.js failed." }
$frame = 'static/milepost-frame/frame.js'
if (-not (Test-Path $frame) -or (Get-Item $frame).Length -lt 5000) { Fail "$frame is missing or empty." }
if (Select-String -Path $frame -Pattern '__mpBridge' -SimpleMatch -Quiet) { Fail "$frame was built against the test bridge stub. Run 'npm run build' again." }

# ---------------------------------------------------------------- register (first run only)
if ((Get-Content 'manifest.yml' -Raw -Encoding UTF8) -match "ecosystem::app/$Placeholder") {
  Step "Registering 'Milepost for Jira' as a new Forge app (first run only; pick the same developer space as Milepost if Forge asks)"
  forge register "Milepost for Jira"
  if ($LASTEXITCODE -ne 0) { Fail "forge register failed." }
}

# ---------------------------------------------------------------- lint + deploy
Step "Linting"
# Lint's output is captured so the script can tell real errors from an approval request. A scope
# change makes a "major version", which Forge won't deploy until it is approved.
$lintLog = Join-Path $env:TEMP 'milepost-forge-lint.txt'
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

Step "Deploying Milepost for Jira to production"
$deployed = $false
for ($attempt = 1; ($attempt -le 3) -and (-not $deployed); $attempt++) {
  if ($attempt -gt 1) {
    Write-Host "The upload failed, which is usually a dropped connection. Trying again in 15 seconds (attempt $attempt of 3)..." -ForegroundColor Yellow
    Start-Sleep -Seconds 15
    $env:NODE_OPTIONS = '--dns-result-order=ipv4first'
  }
  forge deploy -e production @approve
  if ($LASTEXITCODE -eq 0) { $deployed = $true }
}
if (-not $deployed) { Fail "forge deploy failed three times. Check your connection (VPN, proxy or firewall), then run the script again." }

# ---------------------------------------------------------------- install on the demo site
$installed = 'skipped'
if (-not $NoInstall) {
  Step "Installing into Jira on your Forge demo site, to test before you submit (confirm the scopes if Forge asks)"
  forge install --demo-site --product jira -e production
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Install didn't go through; trying an upgrade of an existing install..."
    forge install --upgrade --demo-site --product jira -e production
  }
  $installed = if ($LASTEXITCODE -eq 0) { 'yes' } else { 'failed' }
  if ($installed -eq 'failed') { Write-Host "Installing on the demo site failed. The app is deployed; you can install it later from the developer console." -ForegroundColor Yellow }
}

# ---------------------------------------------------------------- done
$appId = ([regex]::Match((Get-Content 'manifest.yml' -Raw -Encoding UTF8), 'ecosystem::app/([0-9a-f-]{36})')).Groups[1].Value
# A small, secret-free record of the result (Claude reads this to carry on from here).
Set-Content -Path $Result -Value "status=ok`nedition=jira`nappId=$appId`nfolder=$Target`ndemoSiteInstall=$installed`nat=$((Get-Date).ToString('s'))"
Write-Host ""
Write-Host "Done. Milepost for Jira is deployed to production (app id $appId)." -ForegroundColor Green
Write-Host "It lives in $Target. The Codegeist app in $App is unchanged."
Write-Host ""
Write-Host "Next:"
Write-Host "  1. Turn on sharing:   https://developer.atlassian.com/console/myapps/ > Milepost for Jira > Distribution > Edit"
Write-Host "  2. Publish your developer space (you accept the Marketplace Partner Agreement; it can't be undone):"
Write-Host "                        developer console > Settings > Make public on Marketplace"
Write-Host "  3. Create the listing with the text in marketing\LISTING.md and the images in marketing\, then submit."
