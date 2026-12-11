@echo off
title Washivo — registering always-on keep-alive
set WVPATH=C:\Users\Pratham Ramnani\Downloads\washivo

rem 1) revive Washivo whenever you log into Windows
schtasks /Create /TN "Washivo KeepAlive" /TR "wscript.exe \"%WVPATH%\washivo-autostart.vbs\"" /SC ONLOGON /F

rem 2) check every 5 minutes: if the watchdog process was killed, start it again
schtasks /Create /TN "Washivo KeepAlive 5m" /TR "wscript.exe \"%WVPATH%\washivo-autostart.vbs\"" /SC MINUTE /MO 5 /F

echo.
echo Registered tasks:
schtasks /Query /TN "Washivo KeepAlive" /FO LIST | findstr /I "TaskName Status"
schtasks /Query /TN "Washivo KeepAlive 5m" /FO LIST | findstr /I "TaskName Status"
echo.
echo Done. Washivo now survives reboots, logins and process kills.
timeout /t 8
