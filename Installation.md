# Installation

## Option 1: For Users (Pre-Built Release)
1. Download the latest portable `.zip` from **GitHub Releases**.
2. Extract the folder anywhere on your PC.
3. Double-click `start.bat` to launch VAVR-Robot-SE.

---

## Option 2: For Developers (From Source)

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+ recommended)
- [Arduino CLI](https://arduino.github.io/arduino-cli/latest/installation/) *(required for local compilation)*

### 1. Install AVR Core (One-Time Setup)
```powershell
arduino-cli core update-index
arduino-cli core install arduino:avr
```

### 2. Clone & Install Dependencies
```powershell
git clone https://github.com/neew1152/VAVR-Robot-SE.git
cd VAVR-Robot-SE

# Frontend dependencies
npm install

# Compiler server dependencies
cd server
npm install
cd ..
```

### 3. Run Locally
Double-click `start.bat` — **or** run manually in two terminals:

**Terminal 1 (Frontend):**
```powershell
npm run dev
```

**Terminal 2 (Arduino Compiler Server):**
```powershell
cd server
node Server.js
```

## Option 3: Building a Portable Release `.zip` (For Maintainers)

Follow these steps in **PowerShell** from the repository root (`build/` must be in `.gitignore`).

### Prerequisites
- Node.js installed and available in `PATH`
- `arduino-cli` installed and available in `PATH`
- *(Optional)* [GitHub CLI (`gh`)](https://cli.github.com/) for publishing releases from the terminal

### 1. Assemble the Portable Bundle & Create the `.zip`
Adjust `$VER` and `$NAME` as needed (for example, `VAVR-Robot-SE-beta-Portable-$VER` or `VAVR-Robot-SE-Portable-$VER`):

```powershell
$VER  = "v1.0.8"
$NAME = "VAVR-Robot-SE-beta-Portable-$VER"
$OUT  = "build\$NAME"

# Clean previous output for this version
Remove-Item -Recurse -Force $OUT -ErrorAction SilentlyContinue
Remove-Item -Force "$OUT.zip" -ErrorAction SilentlyContinue

# Build the frontend into dist/
npm.cmd run build

# Create folder structure
New-Item -ItemType Directory -Force `
  "$OUT\server", `
  "$OUT\runtime\node", `
  "$OUT\runtime\arduino", `
  "$OUT\runtime\arduino-data", `
  "$OUT\runtime\arduino-user\libraries" | Out-Null

# Copy app files and install production-only server dependencies
Copy-Item -Recurse -Force "dist" "$OUT\dist"
Copy-Item -Recurse -Force "Extensions" "$OUT\Extensions"
Copy-Item -Force "LICENSE" "$OUT\LICENSE"
Copy-Item -Force "server\Server.js", "server\package.json", "server\package-lock.json" "$OUT\server\"
npm.cmd --prefix "$OUT\server" install --omit=dev

# Bundle local Node.js and Arduino CLI binaries
Copy-Item -Force (Get-Command node).Source "$OUT\runtime\node\node.exe"
Copy-Item -Force (Get-Command arduino-cli).Source "$OUT\runtime\arduino\arduino-cli.exe"

# Pre-download the arduino:avr core into the portable folder
$env:ARDUINO_DIRECTORIES_DATA      = (Resolve-Path "$OUT\runtime\arduino-data").Path
$env:ARDUINO_DIRECTORIES_DOWNLOADS = Join-Path $env:ARDUINO_DIRECTORIES_DATA "staging"
$env:ARDUINO_DIRECTORIES_USER      = (Resolve-Path "$OUT\runtime\arduino-user").Path

& "$OUT\runtime\arduino\arduino-cli.exe" core update-index
& "$OUT\runtime\arduino\arduino-cli.exe" core install arduino:avr

# Clean up temporary environment variables
Remove-Item Env:ARDUINO_DIRECTORIES_DATA, Env:ARDUINO_DIRECTORIES_DOWNLOADS, Env:ARDUINO_DIRECTORIES_USER

# Write portable launcher (ASCII encoding avoids UTF-8 BOM issues in cmd.exe)
@'
@echo off
cd /d "%~dp0"

set "PORTABLE=1"
set "ARDUINO_DIRECTORIES_DATA=%~dp0runtime\arduino-data"
set "ARDUINO_DIRECTORIES_DOWNLOADS=%~dp0runtime\arduino-data\staging"
set "ARDUINO_DIRECTORIES_USER=%~dp0runtime\arduino-user"
set "PATH=%~dp0runtime\arduino;%~dp0runtime\node;%PATH%"

echo Starting VAVR-Robot-SE...
"%~dp0runtime\node\node.exe" "%~dp0server\Server.js"
pause
'@ | Set-Content -Path "$OUT\start.bat" -Encoding ASCII

# Write user quick-start instructions
@'
1. Extract this entire ZIP folder somewhere on your PC.
2. Double-click start.bat (keep the console window open while using the simulator).
3. Your browser will open automatically at http://localhost:8080. Close the console window when done.
'@ | Set-Content -Path "$OUT\HOW-TO-RUN.txt" -Encoding ASCII

# Write third-party license notices for bundled binaries
@'
This portable bundle includes unmodified third-party tools:
- Node.js (MIT License) — https://github.com/nodejs/node
- Arduino CLI (GPL-3.0 License) — https://github.com/arduino/arduino-cli
'@ | Set-Content -Path "$OUT\THIRD-PARTY-LICENSES.txt" -Encoding ASCII

# Compress using built-in tar.exe (faster and lighter than Compress-Archive)
tar.exe -a -c -f "$OUT.zip" -C "build" "$NAME"
"{0:N1} MB" -f ((Get-Item "$OUT.zip").Length / 1MB)
```

*(Tip: For later versions, you can copy the existing `runtime\` folder from the previous build instead of re-downloading `arduino:avr`. If your sketches require extra Arduino libraries such as `LiquidCrystal I2C`, install them with `arduino-cli lib install` while `ARDUINO_DIRECTORIES_*` are set.)*

### 2. Test Like a Clean Student PC (Stripped `PATH`)
Open **Command Prompt (`cmd`)**, navigate into the extracted folder, strip global `PATH`, and launch:

```bat
cd /d "build\VAVR-Robot-SE-beta-Portable-v1.0.8"
set PATH=C:\Windows\System32;C:\Windows
.\start.bat
```

*(Use `.\start.bat` inside `cmd.exe` so Windows does not interpret `start.bat` as the built-in `start` command with argument `.bat`. Double-clicking `start.bat` in File Explorer works normally.)*

Verify that `http://localhost:8080` opens automatically and compiling a sketch completes cleanly.

### 3. Publish to GitHub Releases

**Using an existing pushed tag (`--verify-tag`):**
```powershell
gh release create v1.0.8 "build\VAVR-Robot-SE-beta-Portable-v1.0.8.zip" --verify-tag --title "VAVR-Robot-SE v1.0.8" --generate-notes
```

**Creating a new tag as a beta pre-release:**
```powershell
gh release create v1.0.8-beta "build\VAVR-Robot-SE-beta-Portable-v1.0.8.zip" --title "VAVR-Robot-SE v1.0.8-beta" --generate-notes --prerelease
```

*(Add `--draft` to preview before publishing, or attach the `.zip` manually under **GitHub → Releases → Draft a new release**.)*
