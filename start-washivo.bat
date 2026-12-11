@echo off
title Washivo launcher
cd /d "%~dp0"
echo Starting Washivo (always-on mode, hidden)...
wscript.exe washivo-autostart.vbs
timeout /t 2 >nul
echo Done. Washivo runs invisibly in the background now.
echo   PC   : http://localhost:4173
echo   Phone: same Wi-Fi -> current IP shown in washivo-status.txt
echo   Stop : stop-washivo.bat
timeout /t 5
