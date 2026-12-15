@echo off
start "VAVR Dev Server" cmd /k "cd /d "%~dp0" && npm run dev"
start "Arduino Compiler Server" cmd /k "cd /d "%~dp0arduino-compiler-server" && node server.js"
