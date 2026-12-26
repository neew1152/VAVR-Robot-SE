##  Workflow-setup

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

## Building a Portable Release `.zip` 

Follow these steps in **PowerShell** from the repository root (`build/` must be in `.gitignore`).

### Prerequisites
- Node.js installed and available in `PATH`
- `arduino-cli` installed and available in `PATH`
- *(Optional)* [GitHub CLI (`gh`)](https://cli.github.com/) for publishing releases from the terminal

### 1. Assemble the Portable Bundle & Create the `.zip`
Adjust `$VER` and `$NAME` as needed (for example, `VAVR-Robot-SE-beta-Portable-$VER` or `VAVR-Robot-SE-Portable-$VER`):

```powershell
$ErrorActionPreference = "Stop"

if (-not (Test-Path "package.json") -or -not (Test-Path "server\Server.js")) {
  throw "Run this script from the VAVR-Robot-SE repository root."
}

function Resolve-ToolPath {
  param(
    [Parameter(Mandatory = $true)][string]$LocalPath,
    [Parameter(Mandatory = $true)][string]$CommandName
  )
  if (Test-Path $LocalPath) {
    return (Resolve-Path $LocalPath).Path
  }
  $cmd = Get-Command $CommandName -ErrorAction SilentlyContinue
  if ($cmd) {
    return $cmd.Source
  }
  return $null
}

$VER  = "v1.0.8"
$NAME = "VAVR-Robot-SE-Portable-$VER"
$OUT  = "build\$NAME"

# Resolve required and optional binaries before building
$nodeBin   = (Get-Command node -ErrorAction Stop).Source
$cliBin    = Resolve-ToolPath "runtime\arduino\arduino-cli.exe" "arduino-cli"
if (-not $cliBin) {
  throw "arduino-cli.exe not found in runtime\arduino\ or PATH."
}
$lspBin    = Resolve-ToolPath "runtime\arduino\arduino-language-server.exe" "arduino-language-server"
$clangdBin = Resolve-ToolPath "runtime\arduino\clangd.exe" "clangd"

# Clean previous output for this version
Remove-Item -Recurse -Force $OUT -ErrorAction SilentlyContinue
Remove-Item -Force "$OUT.zip" -ErrorAction SilentlyContinue

# Build the frontend into dist/
Write-Host "Building frontend..." -ForegroundColor Cyan
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed (exit $LASTEXITCODE)." }

# Create folder structure
New-Item -ItemType Directory -Force `
  "$OUT\server", `
  "$OUT\runtime\node", `
  "$OUT\runtime\arduino", `
  "$OUT\runtime\arduino-data", `
  "$OUT\runtime\arduino-user\libraries" | Out-Null

# Copy app files and install production-only server dependencies (including ws)
Copy-Item -Recurse -Force "dist" "$OUT\dist"
if (Test-Path "Libraries") {
  Copy-Item -Recurse -Force "Libraries" "$OUT\Libraries"
}
if (Test-Path "LICENSE") {
  Copy-Item -Force "LICENSE" "$OUT\LICENSE"
}
Copy-Item -Force "server\Server.js", "server\package.json", "server\package-lock.json" "$OUT\server\"

Write-Host "Installing production server dependencies..." -ForegroundColor Cyan
npm.cmd --prefix "$OUT\server" install --omit=dev
if ($LASTEXITCODE -ne 0) { throw "Server npm install failed (exit $LASTEXITCODE)." }

# Bundle Node.js, Arduino CLI, and LSP binaries
Copy-Item -Force $nodeBin "$OUT\runtime\node\node.exe"
Copy-Item -Force $cliBin  "$OUT\runtime\arduino\arduino-cli.exe"

if ($lspBin -and $clangdBin) {
  Copy-Item -Force $lspBin    "$OUT\runtime\arduino\arduino-language-server.exe"
  Copy-Item -Force $clangdBin "$OUT\runtime\arduino\clangd.exe"

  # Support standalone LLVM clangd (copies builtin lib\ headers if present)
  if (Test-Path "runtime\lib") {
    Copy-Item -Recurse -Force "runtime\lib" "$OUT\runtime\lib"
  } else {
    $clangdParent = Split-Path (Split-Path $clangdBin -Parent) -Parent
    $siblingLib = Join-Path $clangdParent "lib"
    if ((Split-Path (Split-Path $clangdBin -Parent) -Leaf) -ieq "bin" -and (Test-Path (Join-Path $siblingLib "clang"))) {
      Copy-Item -Recurse -Force $siblingLib "$OUT\runtime\lib"
    }
  }
  Write-Host "Bundled LSP binaries (arduino-language-server + clangd)." -ForegroundColor Green
} else {
  Write-Warning "Missing arduino-language-server.exe or clangd.exe — LSP will be disabled in this portable build."
}

# Pre-download the arduino:avr core into the portable folder
Write-Host "Downloading arduino:avr core into portable runtime..." -ForegroundColor Cyan
$env:ARDUINO_DIRECTORIES_DATA      = (Resolve-Path "$OUT\runtime\arduino-data").Path
$env:ARDUINO_DIRECTORIES_DOWNLOADS = Join-Path $env:ARDUINO_DIRECTORIES_DATA "staging"
$env:ARDUINO_DIRECTORIES_USER      = (Resolve-Path "$OUT\runtime\arduino-user").Path

try {
  & "$OUT\runtime\arduino\arduino-cli.exe" core update-index
  if ($LASTEXITCODE -ne 0) { throw "arduino-cli core update-index failed." }

  & "$OUT\runtime\arduino\arduino-cli.exe" core install arduino:avr
  if ($LASTEXITCODE -ne 0) { throw "arduino-cli core install arduino:avr failed." }
} finally {
  Remove-Item Env:ARDUINO_DIRECTORIES_DATA, Env:ARDUINO_DIRECTORIES_DOWNLOADS, Env:ARDUINO_DIRECTORIES_USER -ErrorAction SilentlyContinue
}

# Write portable launcher (ASCII encoding avoids UTF-8 BOM issues in cmd.exe)
@'
@echo off
cd /d "%~dp0"

set "PORTABLE=1"
set "USE_REPO_LIBRARIES=1"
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
- Arduino Language Server (AGPL-3.0 License) — https://github.com/arduino/arduino-language-server
- clangd / LLVM (Apache-2.0 with LLVM Exceptions) — https://github.com/clangd/clangd
'@ | Set-Content -Path "$OUT\THIRD-PARTY-LICENSES.txt" -Encoding ASCII

# Compress using built-in tar.exe
Write-Host "Compressing $OUT.zip..." -ForegroundColor Cyan
tar.exe -a -c -f "$OUT.zip" -C "build" "$NAME"
if ($LASTEXITCODE -ne 0) { throw "tar.exe failed (exit $LASTEXITCODE)." }

$sizeMB = "{0:N1} MB" -f ((Get-Item "$OUT.zip").Length / 1MB)
Write-Host "Done: $OUT.zip ($sizeMB)" -ForegroundColor Green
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
