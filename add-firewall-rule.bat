@echo off
netsh advfirewall firewall delete rule name="Washivo app 4173" >nul 2>&1
netsh advfirewall firewall add rule name="Washivo app 4173" dir=in action=allow protocol=TCP localport=4173
netsh advfirewall firewall show rule name="Washivo app 4173" | findstr /C:"Rule Name" /C:"Enabled" /C:"Action"
