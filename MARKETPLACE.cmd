@echo off
rem Double-click to build "Milepost for Jira" (the Marketplace edition) next to this folder,
rem register it as its own Forge app, deploy it to production and install it on your demo site.
rem This folder (the Codegeist app and its installation link) is not changed.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\marketplace.ps1" %*
pause
