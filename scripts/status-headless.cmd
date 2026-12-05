@echo off
rem Estado del farmeo sin ventana: si hay instancia viva, con que PID, y las
rem ultimas lineas del log. Sale con 0 si farmea y 1 si no hay instancia.
setlocal
set "LOCK=%APPDATA%\Ciberespai\headless.lock"
if defined CIBERESPAI_USER_DATA set "LOCK=%CIBERESPAI_USER_DATA%\headless.lock"
set "LOG=%~dp0headless.log"
if defined CIBERESPAI_LOG set "LOG=%CIBERESPAI_LOG%"
set "ALIVE="

if not exist "%LOCK%" goto nolock

set "PID="
for /f "usebackq delims=" %%p in ("%LOCK%") do set "PID=%%p"
if not defined PID goto emptylock

rem El PID solo cuenta si sigue siendo Ciberespai.exe (pudo reutilizarse).
for /f "tokens=1,2 delims=," %%a in ('tasklist /FI "PID eq %PID%" /NH /FO CSV 2^>nul') do (
  if /i "%%~a"=="Ciberespai.exe" if "%%~b"=="%PID%" set "ALIVE=1"
)
if not defined ALIVE goto deadlock

for %%f in ("%LOCK%") do set "STAMP=%%~tf"
echo [status] FARMENADO: Ciberespai.exe con PID %PID% ^(cerrojo actualizado %STAMP%^).
goto logs

:nolock
echo [status] SIN INSTANCIA: no existe "%LOCK%".
goto logs

:emptylock
echo [status] SIN INSTANCIA: el cerrojo esta vacio.
goto logs

:deadlock
echo [status] SIN INSTANCIA: el cerrojo apunta al PID "%PID%" y ese proceso ya no existe.

:logs
echo.
if exist "%LOG%" (
  echo --- ultimas lineas de "%LOG%" ---
  powershell -NoProfile -Command "Get-Content -LiteralPath '%LOG%' -Encoding UTF8 -Tail 15"
) else (
  echo [status] Sin log en "%LOG%". Arrancalo con la redireccion de la tarea.
)
if defined ALIVE exit /b 0
exit /b 1
