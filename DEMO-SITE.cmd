@echo off
rem Double-click to deploy Milepost to production and install it on your Forge demo site
rem (forge site provision: a free site with Jira, Confluence and Rovo, like the ones judges use).
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\deploy.ps1" -DemoSite %*
echo.
pause
