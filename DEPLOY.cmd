@echo off
rem Double-click to log in, test, build, deploy and install Milepost.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\deploy.ps1" %*
echo.
pause
