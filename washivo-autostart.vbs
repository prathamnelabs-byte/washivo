' Washivo autostart — runs the watchdog hidden, fully detached from any window.
' Double-click to start now; also lives in the Windows Startup folder so it
' starts automatically every time Windows boots/logs in.
' The watchdog exits by itself if already running (single-instance lock).
' Stop everything with stop-washivo.bat.
Option Explicit
Dim sh, fso, nodeExe, script
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

script = fso.GetParentFolderName(WScript.ScriptFullName) & "\server\watchdog.js"
If Not fso.FileExists(script) Then
  script = "C:\Users\Pratham Ramnani\Downloads\washivo\server\watchdog.js"
End If
nodeExe = "C:\Program Files\nodejs\node.exe"

' 0 = hidden window, False = don't wait (fully detached)
sh.Run """" & nodeExe & """ """ & script & """", 0, False
