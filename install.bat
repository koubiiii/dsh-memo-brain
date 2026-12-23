@echo off
chcp 65001 >nul
cd /d "%~dp0"
node "%~dp0scripts\adapt-dsh.mjs" install %*
if errorlevel 1 pause
