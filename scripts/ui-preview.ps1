<#
  Starts the dev-only UI preview (mock API, no Clerk, no backend) at http://localhost:3100
  Usage:  powershell -File scripts/ui-preview.ps1 [-Port 3100]
  Roles:  ?role=PLATFORM_ADMIN|DISTRICT_AUDITOR|DISTRICT_AUTHORITY|IMPLEMENTING_AGENCY|MP_OFFICE  (remembered per tab)
  States: ?mock=ok|empty|error|slow
  Equivalent (cmd):        set REACT_APP_UI_PREVIEW=true&& set BROWSER=none&& set PORT=3100&& npm start
  Equivalent (PowerShell): $env:REACT_APP_UI_PREVIEW='true'; $env:BROWSER='none'; $env:PORT='3100'; npm start
#>
param([int]$Port = 3100)
$frontend = Join-Path (Split-Path -Parent $PSScriptRoot) 'frontend'
Set-Location $frontend
$env:REACT_APP_UI_PREVIEW = 'true'
$env:BROWSER = 'none'
$env:PORT = "$Port"
npm start
