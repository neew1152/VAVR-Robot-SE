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