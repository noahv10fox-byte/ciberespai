@echo off
rem Para el farmeo sin ventana a partir del PID de headless.lock. Comprueba que
rem el PID siga siendo Ciberespai.exe antes de matarlo (un PID puede reutilizarse).
setlocal
set "LOCK=%APPDATA%\Ciberespai\headless.lock"
if defined CIBERESPAI_USER_DATA set "LOCK=%CIBERESPAI_USER_DATA%\headless.lock"

if not exist "%LOCK%" (
  echo [stop] No se encontro ninguna instancia: "%LOCK%" no existe.
  exit /b 0
)

set "PID="
for /f "usebackq delims=" %%p in ("%LOCK%") do set "PID=%%p"

set "FOUND="
if defined PID for /f "tokens=1,2 delims=," %%a in ('tasklist /FI "PID eq %PID%" /NH /FO CSV 2^>nul') do (
  if /i "%%~a"=="Ciberespai.exe" if "%%~b"=="%PID%" set "FOUND=1"
)

if not defined FOUND (
  echo [stop] El PID "%PID%" ya no es Ciberespai; se borra el cerrojo huerfano.
  del "%LOCK%" >nul 2>&1
  exit /b 0
)

taskkill /PID %PID% /T /F >nul 2>&1
if errorlevel 1 (
  echo [stop] No se pudo parar el PID %PID%. Prueba como administrador.
  exit /b 1
)

set "NOW="
for /f "usebackq delims=" %%p in ("%LOCK%") do set "NOW=%%p"
if "%NOW%"=="%PID%" del "%LOCK%" >nul 2>&1

echo [stop] Ciberespai detenido (PID %PID%).
exit /b 0
