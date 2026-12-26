@echo off
chcp 65001 >nul
cd /d "%~dp0"
call npm run build:show
if errorlevel 1 (pause & exit /b 1)
node server\launch.mjs
pause
