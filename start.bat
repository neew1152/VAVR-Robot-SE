@echo off
wt -w new new-tab -d "%~dp0." --title "VAVR Dev Server" --suppressApplicationTitle cmd /k npm run dev ; new-tab -d "%~dp0server" --title "Arduino Compiler Server" --suppressApplicationTitle cmd /k node Server.js
timeout /t 2 /nobreak >nul
start "" "http://localhost:5173/"