@echo off
cd /d "%~dp0"
echo Abriendo panel de administracion...
node panel-servidor.js
if errorlevel 1 pause
