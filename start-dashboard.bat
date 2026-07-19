@echo off
setlocal
cd /d "%~dp0"

if not exist node_modules (
  echo Installing dependencies - this only happens once...
  call npm install
  if errorlevel 1 goto :error
)

echo Starting dashboard - connects to iRacing if it's running.
echo Open http://localhost:8899 in your browser.
echo Close this window to stop the server.
echo.
call npm start
goto :end

:error
echo.
echo Something went wrong during npm install - see above.

:end
echo.
pause
