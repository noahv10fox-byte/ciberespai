@echo off
rem Ciberespai sin ventana: farmea en un servidor encendido siempre, sin
rem ventana, bandeja ni sesion de escritorio/RDP.
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0Ciberespai.exe" "%~dp0resources\app.asar\src\headless.mjs"
