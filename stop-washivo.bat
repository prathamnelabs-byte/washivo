@echo off
title Stopping Washivo...
cd /d "%~dp0"
if exist washivo.pid (
  set /p WVPID=<washivo.pid
  echo Stopping Washivo (watchdog pid %WVPID%) and everything it runs...
  taskkill /PID %WVPID% /T /F >nul 2>&1
  del washivo.pid >nul 2>&1
) else (
  echo Washivo is not running.
)
echo.
echo To start again: start-washivo.bat   (or just restart Windows - it auto-starts)
timeout /t 6
