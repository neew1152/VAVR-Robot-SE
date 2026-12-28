The simulator mixes standard **`POP32.h`** features with RoboSIM-specific helpers (`track_*`, `ssl`/`ssr`, `ultrasonic()`, and the gripper color sensor). To avoid symbol collisions on a real **INEX POP-32i**, it is split into two composable header files:

1. **`RoboSIM_POP32.h`** — Extension library containing the line-tracking/turning routines (`cod_01.ino` & `turn.ino`), `ultrasonic()`, color constants, RGB-to-color classifier, and color sensor API. Works directly with the official **`<POP32.h>`** on hardware or with **`POP32_Sim.h`** on a PC.
2. **`POP32_Sim.h`** — Standalone extraction of the simulator's core `POP32.h` layer (pins, motor macros, all 89 notes, all 7 bitmaps, 5×7 OLED font, `analog`/`knob` scaling math, switches + `_bmp` waits, `sound`/`beep`, `servo`, 2WD/4WD motor routines, `oled` SSD1309 class, `Serial`, and HAL hooks).

---

### 1. `RoboSIM_POP32.h` (Extension Library — Real POP-32i & Simulator)

```cpp
#ifndef ROBOSIM_POP32_H
#define ROBOSIM_POP32_H

#include <stdint.h>
#include <math.h>

// Automatically select official POP32.h if installed, otherwise fall back to POP32_Sim.h
#if defined(ROBOSIM_USE_SIM_HEADER)
  #include "POP32_Sim.h"
#elif defined(__has_include)
  #if __has_include(<POP32.h>)
    #include <POP32.h>
  #else
    #include "POP32_Sim.h"
  #endif
#else
  #include <POP32.h>
#endif

// ==========================================
// Configurable Sensor Pins (Override before #include)
// ==========================================
#ifndef ROBOSIM_PIN_ULTRASONIC
  #define ROBOSIM_PIN_ULTRASONIC A0
#endif
#ifndef ROBOSIM_PIN_JC_L
  #define ROBOSIM_PIN_JC_L A1
#endif
#ifndef ROBOSIM_PIN_LINE_L
  #define ROBOSIM_PIN_LINE_L A3
#endif
#ifndef ROBOSIM_PIN_LINE_R
  #define ROBOSIM_PIN_LINE_R A6
#endif
#ifndef ROBOSIM_PIN_JC_R
  #define ROBOSIM_PIN_JC_R A8
#endif

// ==========================================
// Color Sensor Constants & Types
// ==========================================
enum RoboSimColorId {
  COLOR_NONE   = 0,
  COLOR_RED    = 1,
  COLOR_GREEN  = 2,
  COLOR_BLUE   = 3,
  COLOR_YELLOW = 4,
  COLOR_ORANGE = 5,
  COLOR_WHITE  = 6,
  COLOR_BLACK  = 7,
  COLOR_PURPLE = 8
};

struct RoboSimColorReading {
  int id;
  const char* name;
  uint8_t r;
  uint8_t g;
  uint8_t b;
};

#ifdef ROBOSIM_USE_EXTERN_MID
extern int mid_L;
extern int mid_l;
extern int mid_r;
extern int mid_R;
#endif

namespace robosim {

inline int32_t clampInt(int32_t v, int32_t lo, int32_t hi) {
  return (v < lo) ? lo : ((v > hi) ? hi : v);
}

struct LineState {
  int mid_L = 2000;
  int mid_l = 2000;
  int mid_r = 2000;
  int mid_R = 2000;
  int32_t pdPrev = 0;
};

inline LineState& lineState() {
  static LineState st;
  return st;
}

inline int getMid_L() {
#ifdef ROBOSIM_USE_EXTERN_MID
  return ::mid_L;
#else
  return lineState().mid_L;
#endif
}

inline int getMid_l() {
#ifdef ROBOSIM_USE_EXTERN_MID
  return ::mid_l;
#else
  return lineState().mid_l;
#endif
}

inline int getMid_r() {
#ifdef ROBOSIM_USE_EXTERN_MID
  return ::mid_r;
#else
  return lineState().mid_r;
#endif
}

inline int getMid_R() {
#ifdef ROBOSIM_USE_EXTERN_MID
  return ::mid_R;
#else
  return lineState().mid_R;
#endif
}

struct ColorState {
  bool hasObject = false;
  uint8_t r = 0;
  uint8_t g = 0;
  uint8_t b = 0;
};

inline ColorState& colorState() {
  static ColorState st;
  return st;
}

inline const char* colorIdToName(int id) {
  switch (id) {
    case COLOR_RED:    return "RED";
    case COLOR_GREEN:  return "GREEN";
    case COLOR_BLUE:   return "BLUE";
    case COLOR_YELLOW: return "YELLOW";
    case COLOR_ORANGE: return "ORANGE";
    case COLOR_WHITE:  return "WHITE";
    case COLOR_BLACK:  return "BLACK";
    case COLOR_PURPLE: return "PURPLE";
    default:           return "NONE";
  }
}

inline RoboSimColorReading classifyRgbColor(uint8_t r, uint8_t g, uint8_t b) {
  const float rn = r / 255.0f;
  const float gn = g / 255.0f;
  const float bn = b / 255.0f;

  float maxC = rn;
  if (gn > maxC) maxC = gn;
  if (bn > maxC) maxC = bn;

  float minC = rn;
  if (gn < minC) minC = gn;
  if (bn < minC) minC = bn;

  const float delta = maxC - minC;
  const float light = (maxC + minC) * 0.5f;
  const float denom = 1.0f - fabsf(2.0f * light - 1.0f);
  const float sat = (delta == 0.0f || denom < 1e-6f) ? 0.0f : (delta / denom);

  if (light < 0.14f) {
    return { COLOR_BLACK, "BLACK", r, g, b };
  }
  if (sat < 0.14f) {
    return (light > 0.55f)
      ? RoboSimColorReading{ COLOR_WHITE, "WHITE", r, g, b }
      : RoboSimColorReading{ COLOR_BLACK, "BLACK", r, g, b };
  }

  float hue = 0.0f;
  if (maxC == rn) {
    hue = 60.0f * fmodf((gn - bn) / delta, 6.0f);
  } else if (maxC == gn) {
    hue = 60.0f * ((bn - rn) / delta + 2.0f);
  } else {
    hue = 60.0f * ((rn - gn) / delta + 4.0f);
  }
  if (hue < 0.0f) hue += 360.0f;

  int id = COLOR_PURPLE;
  if (hue < 16.0f || hue >= 340.0f) id = COLOR_RED;
  else if (hue < 42.0f)             id = COLOR_ORANGE;
  else if (hue < 72.0f)             id = COLOR_YELLOW;
  else if (hue < 170.0f)            id = COLOR_GREEN;
  else if (hue < 260.0f)            id = COLOR_BLUE;

  return { id, colorIdToName(id), r, g, b };
}

// Feed RGB values from a real sensor or test harness
inline void setColorRGB(uint8_t r, uint8_t g, uint8_t b, bool detected = true) {
  colorState().r = r;
  colorState().g = g;
  colorState().b = b;
  colorState().hasObject = detected;
}

inline void clearColorReading() {
  colorState().r = 0;
  colorState().g = 0;
  colorState().b = 0;
  colorState().hasObject = false;
}

} // namespace robosim

// ==========================================
// Optional Adafruit_TCS34725 Integration
// Define ROBOSIM_USE_TCS34725 to read a real I2C TCS34725 sensor.
// ==========================================
#ifdef ROBOSIM_USE_TCS34725
  #include <Wire.h>
  #include <Adafruit_TCS34725.h>
  extern Adafruit_TCS34725 tcs;

  inline RoboSimColorReading robosimReadActiveColor() {
    float rf = 0.0f, gf = 0.0f, bf = 0.0f;
    tcs.getRGB(&rf, &gf, &bf);
    uint8_t r = (uint8_t)robosim::clampInt((int32_t)lroundf(rf), 0, 255);
    uint8_t g = (uint8_t)robosim::clampInt((int32_t)lroundf(gf), 0, 255);
    uint8_t b = (uint8_t)robosim::clampInt((int32_t)lroundf(bf), 0, 255);
    return robosim::classifyRgbColor(r, g, b);
  }
#else
  inline RoboSimColorReading robosimReadActiveColor() {
    const robosim::ColorState& cs = robosim::colorState();
    if (!cs.hasObject) {
      return { COLOR_NONE, "NONE", 0, 0, 0 };
    }
    return robosim::classifyRgbColor(cs.r, cs.g, cs.b);
  }

  #ifndef ROBOSIM_NO_DEFAULT_TCS
  struct RoboSimTcsStub {
    bool begin() { return true; }

    void getRGB(int* r, int* g, int* b) {
      const RoboSimColorReading c = robosimReadActiveColor();
      if (r) *r = c.r;
      if (g) *g = c.g;
      if (b) *b = c.b;
    }

    void getRGB(float* r, float* g, float* b) {
      const RoboSimColorReading c = robosimReadActiveColor();
      if (r) *r = (float)c.r;
      if (g) *g = (float)c.g;
      if (b) *b = (float)c.b;
    }

    void getRawData(uint16_t* r, uint16_t* g, uint16_t* b, uint16_t* clear) {
      const RoboSimColorReading c = robosimReadActiveColor();
      const uint16_t rr = (uint16_t)c.r * 16u;
      const uint16_t gg = (uint16_t)c.g * 16u;
      const uint16_t bb = (uint16_t)c.b * 16u;
      if (r) *r = rr;
      if (g) *g = gg;
      if (b) *b = bb;
      if (clear) *clear = (uint16_t)(rr + gg + bb);
    }
  };

  static RoboSimTcsStub tcs;
  #endif
#endif

// ==========================================
// Color Sensor Public API
// ==========================================
inline int getColor() {
  return robosimReadActiveColor().id;
}

inline int readColor() {
  return getColor();
}

inline const char* getColorName() {
  return robosimReadActiveColor().name;
}

inline int readColorR() {
  return robosimReadActiveColor().r;
}

inline int readColorG() {
  return robosimReadActiveColor().g;
}

inline int readColorB() {
  return robosimReadActiveColor().b;
}

// ==========================================
// Ultrasonic Sensor Public API (ZX-SONAR1M, 2-100 cm)
// ==========================================
inline int ultrasonic(int pin = ROBOSIM_PIN_ULTRASONIC) {
  return analog(pin, 100);
}

// ==========================================
// Line Tracking & Turning API (from cod_01.ino & turn.ino)
// Default straddling pair: A3 / A6 | Junction pair: A1 / A8
// ==========================================
inline void track_set_mid(int midL, int midl, int midr, int midR) {
#ifdef ROBOSIM_USE_EXTERN_MID
  ::mid_L = midL;
  ::mid_l = midl;
  ::mid_r = midr;
  ::mid_R = midR;
#else
  robosim::lineState().mid_L = midL;
  robosim::lineState().mid_l = midl;
  robosim::lineState().mid_r = midr;
  robosim::lineState().mid_R = midR;
#endif
}

inline void track_reset_pid() {
  robosim::lineState().pdPrev = 0;
}

inline void track_line(int speed) {
  const int32_t sL = analog(ROBOSIM_PIN_LINE_L, 1000);
  const int32_t sR = analog(ROBOSIM_PIN_LINE_R, 1000);
  const int32_t err = sL - sR;
  const int32_t deriv = err - robosim::lineState().pdPrev;
  robosim::lineState().pdPrev = err;

  const int32_t sp = robosim::clampInt(speed, 10, 100);
  const int32_t turn = (err * sp * 7) / 10000 + (deriv * sp * 14) / 10000;
  const int powL = (int)robosim::clampInt(sp + turn, -90, 100);
  const int powR = (int)robosim::clampInt(sp - turn, -90, 100);
  fd2(powL, powR);
}

inline void track_time(int speed, int ms) {
  const unsigned long tStart = millis();
  const unsigned long dur = (ms > 0) ? (unsigned long)ms : 0UL;
  track_reset_pid();
  while ((millis() - tStart) < dur) {
    track_line(speed);
  }
}

inline void track_jc(int speed,
                     int thJcL = robosim::getMid_L(),
                     int thJcR = robosim::getMid_R()) {
  track_reset_pid();
  const unsigned long tStart = millis();

  // Clear current intersection line if starting on top of it
  while ((millis() - tStart) < 160UL &&
         analog(ROBOSIM_PIN_JC_L) < thJcL &&
         analog(ROBOSIM_PIN_JC_R) < thJcR) {
    fd(speed);
  }

  int hits = 0;
  while (hits < 2) {
    if (analog(ROBOSIM_PIN_JC_L) < thJcL && analog(ROBOSIM_PIN_JC_R) < thJcR) {
      hits++;
    } else {
      hits = 0;
    }
    track_line(speed);
  }
  ao();
}

inline void track_jc_cross(int speed,
                           int crossMs,
                           int thJcL = robosim::getMid_L(),
                           int thJcR = robosim::getMid_R()) {
  track_jc(speed, thJcL, thJcR);
  if (crossMs > 0) {
    fd(speed);
    delay(crossMs);
  }
  ao();
}

inline void ssr(int speed,
                int thLineL = robosim::getMid_l(),
                int thLineR = robosim::getMid_r()) {
  const int sp = (int)robosim::clampInt(speed < 0 ? -speed : speed, 20, 100);
  const unsigned long tStart = millis();
  sr(sp);
  delay(9000 / sp);
  while (analog(ROBOSIM_PIN_LINE_R) < thLineR && (millis() - tStart) < 4000UL) {}
  while (analog(ROBOSIM_PIN_LINE_R) >= thLineR && (millis() - tStart) < 4000UL) {}
  while (analog(ROBOSIM_PIN_LINE_R) < thLineR &&
         analog(ROBOSIM_PIN_LINE_L) >= thLineL &&
         (millis() - tStart) < 4000UL) {}
  ao();
  delay(30);
}

inline void ssl(int speed,
                int thLineL = robosim::getMid_l(),
                int thLineR = robosim::getMid_r()) {
  const int sp = (int)robosim::clampInt(speed < 0 ? -speed : speed, 20, 100);
  const unsigned long tStart = millis();
  sl(sp);
  delay(9000 / sp);
  while (analog(ROBOSIM_PIN_LINE_L) < thLineL && (millis() - tStart) < 4000UL) {}
  while (analog(ROBOSIM_PIN_LINE_L) >= thLineL && (millis() - tStart) < 4000UL) {}
  while (analog(ROBOSIM_PIN_LINE_L) < thLineL &&
         analog(ROBOSIM_PIN_LINE_R) >= thLineR &&
         (millis() - tStart) < 4000UL) {}
  ao();
  delay(30);
}

inline void u_turn(int speed,
                   int thLineL = robosim::getMid_l(),
                   int thLineR = robosim::getMid_r()) {
  ssr(speed, thLineL, thLineR);
  ssr(speed, thLineL, thLineR);
  ao();
}

#endif // ROBOSIM_POP32_H
```

---

### 2. `POP32_Sim.h` (Standalone Extracted `POP32.h` Core)

```cpp
#ifndef POP32_SIM_H
#define POP32_SIM_H

#include <stdint.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#ifndef ARDUINO
  #include <chrono>
  #include <thread>
#endif

// ==========================================
// Pin & Logic Constants
// ==========================================
#ifndef A0
  static const int A0 = 0;
  static const int A1 = 1;
  static const int A2 = 2;
  static const int A3 = 3;
  static const int A4 = 4;
  static const int A5 = 5;
  static const int A6 = 6;
  static const int A7 = 7;
  static const int A8 = 8;
#endif

#ifndef PA0
  static const int PA0 = 0;
  static const int PA1 = 1;
  static const int PA2 = 2;
  static const int PA3 = 3;
  static const int PA4 = 4;
  static const int PA5 = 5;
  static const int PA6 = 6;
  static const int PA7 = 7;
#endif

#ifndef PC13
  static const int PC13 = 13;
#endif
#ifndef PB2
  static const int PB2 = 2;
#endif
#ifndef PB5
  static const int PB5 = 5;
#endif

#ifndef ARDUINO
  static const int HIGH = 1;
  static const int LOW  = 0;
  static const int INPUT = 0;
  static const int OUTPUT = 1;
  static const int INPUT_PULLUP = 2;
  static const int INPUT_PULLDOWN = 3;
#endif

static const int __MTR_ALL  = 100;
static const int __MTR_MR12 = 112;
static const int __MTR_MR21 = 121;

// ==========================================
// Musical Note Frequencies (Hz)
// ==========================================
enum Pop32Note {
  B_0 = 31,
  C_1 = 33,  CS_1 = 35,  D_1 = 37,  DS_1 = 39,  E_1 = 41,  F_1 = 44,  FS_1 = 46,  G_1 = 49,  GS_1 = 52,  A_1 = 55,  AS_1 = 58,  B_1 = 62,
  C_2 = 65,  CS_2 = 69,  D_2 = 73,  DS_2 = 78,  E_2 = 82,  F_2 = 87,  FS_2 = 93,  G_2 = 98,  GS_2 = 104, A_2 = 110, AS_2 = 117, B_2 = 123,
  C_3 = 131, CS_3 = 139, D_3 = 147, DS_3 = 156, E_3 = 165, F_3 = 175, FS_3 = 185, G_3 = 196, GS_3 = 208, A_3 = 220, AS_3 = 233, B_3 = 247,
  C_4 = 262, CS_4 = 277, D_4 = 294, DS_4 = 311, E_4 = 330, F_4 = 349, FS_4 = 370, G_4 = 392, GS_4 = 415, A_4 = 440, AS_4 = 466, B_4 = 494,
  C_5 = 523, CS_5 = 554, D_5 = 587, DS_5 = 622, E_5 = 659, F_5 = 698, FS_5 = 740, G_5 = 784, GS_5 = 831, A_5 = 880, AS_5 = 932, B_5 = 988,
  C_6 = 1047, CS_6 = 1109, D_6 = 1175, DS_6 = 1245, E_6 = 1319, F_6 = 1397, FS_6 = 1480, G_6 = 1568, GS_6 = 1661, A_6 = 1760, AS_6 = 1865, B_6 = 1976,
  C_7 = 2093, CS_7 = 2217, D_7 = 2349, DS_7 = 2489, E_7 = 2637, F_7 = 2794, FS_7 = 2960, G_7 = 3136, GS_7 = 3322, A_7 = 3520, AS_7 = 3729, B_7 = 3951,
  C_8 = 4186, CS_8 = 4435, D_8 = 4699, DS_8 = 4978
};

// ==========================================
// POP32.h 16x16 Switch Icon Bitmaps
// ==========================================
static const uint8_t bmpSWAup[32] = {
  0x00,0x00,0x00,0x00,0x0F,0xF0,0x18,0x18,0x11,0x88,0x12,0x48,0x13,0xC8,0x12,0x48,
  0x12,0x48,0x10,0x08,0x10,0x08,0x10,0x08,0x7F,0xFE,0x7F,0xFE,0x00,0x00,0x00,0x00
};
static const uint8_t bmpSWAdown[32] = {
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x0F,0xF0,0x18,0x18,0x11,0x88,0x12,0x48,
  0x13,0xC8,0x12,0x48,0x12,0x48,0x10,0x08,0x7F,0xFE,0x7F,0xFE,0x00,0x00,0x00,0x00
};
static const uint8_t bmpSWBup[32] = {
  0x00,0x00,0x00,0x00,0x0F,0xF0,0x18,0x18,0x13,0x88,0x12,0x48,0x13,0x88,0x12,0x48,
  0x13,0x88,0x10,0x08,0x10,0x08,0x10,0x08,0x7F,0xFE,0x7F,0xFE,0x00,0x00,0x00,0x00
};
static const uint8_t bmpSWBdown[32] = {
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x0F,0xF0,0x18,0x18,0x13,0x88,0x12,0x48,
  0x13,0x88,0x12,0x48,0x13,0x88,0x10,0x08,0x7F,0xFE,0x7F,0xFE,0x00,0x00,0x00,0x00
};
static const uint8_t bmpSWOKup[32] = {
  0x00,0x00,0x00,0x00,0x3F,0xFC,0x40,0x02,0x4E,0x4A,0x51,0x52,0x51,0x62,0x51,0x52,
  0x4E,0x4A,0x40,0x02,0x40,0x02,0x40,0x02,0xFF,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00
};
static const uint8_t bmpSWOKdown[32] = {
  0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x3F,0xFC,0x40,0x02,0x4E,0x4A,0x51,0x52,
  0x51,0x62,0x51,0x52,0x4E,0x4A,0x40,0x02,0xFF,0xFF,0xFF,0xFF,0x00,0x00,0x00,0x00
};
static const uint8_t bmp16blank[32] = { 0 };

// ==========================================
// Adafruit_GFX 5x7 ASCII Font (Chars 32..126)
// ==========================================
static const uint8_t POP32_OLED_FONT_5X7[95 * 5] = {
  0x00,0x00,0x00,0x00,0x00, 0x00,0x00,0x5F,0x00,0x00, 0x00,0x07,0x00,0x07,0x00, 0x14,0x7F,0x14,0x7F,0x14,
  0x24,0x2A,0x7F,0x2A,0x12, 0x23,0x13,0x08,0x64,0x62, 0x36,0x49,0x55,0x22,0x50, 0x00,0x05,0x03,0x00,0x00,
  0x00,0x1C,0x22,0x41,0x00, 0x00,0x41,0x22,0x1C,0x00, 0x14,0x08,0x3E,0x08,0x14, 0x08,0x08,0x3E,0x08,0x08,
  0x00,0x50,0x30,0x00,0x00, 0x08,0x08,0x08,0x08,0x08, 0x00,0x60,0x60,0x00,0x00, 0x20,0x10,0x08,0x04,0x02,
  0x3E,0x51,0x49,0x45,0x3E, 0x00,0x42,0x7F,0x40,0x00, 0x42,0x61,0x51,0x49,0x46, 0x21,0x41,0x45,0x4B,0x31,
  0x18,0x14,0x12,0x7F,0x10, 0x27,0x45,0x45,0x45,0x39, 0x3C,0x4A,0x49,0x49,0x30, 0x01,0x71,0x09,0x05,0x03,
  0x36,0x49,0x49,0x49,0x36, 0x06,0x49,0x49,0x29,0x1E, 0x00,0x36,0x36,0x00,0x00, 0x00,0x56,0x36,0x00,0x00,
  0x08,0x14,0x22,0x41,0x00, 0x14,0x14,0x14,0x14,0x14, 0x00,0x41,0x22,0x14,0x08, 0x02,0x01,0x51,0x09,0x06,
  0x32,0x49,0x79,0x41,0x3E, 0x7E,0x11,0x11,0x11,0x7E, 0x7F,0x49,0x49,0x49,0x36, 0x3E,0x41,0x41,0x41,0x22,
  0x7F,0x41,0x41,0x22,0x1C, 0x7F,0x49,0x49,0x49,0x41, 0x7F,0x09,0x09,0x09,0x01, 0x3E,0x41,0x49,0x49,0x7A,
  0x7F,0x08,0x08,0x08,0x7F, 0x00,0x41,0x7F,0x41,0x00, 0x20,0x40,0x41,0x3F,0x01, 0x7F,0x08,0x14,0x22,0x41,
  0x7F,0x40,0x40,0x40,0x40, 0x7F,0x02,0x0C,0x02,0x7F, 0x7F,0x04,0x08,0x10,0x7F, 0x3E,0x41,0x41,0x41,0x3E,
  0x7F,0x09,0x09,0x09,0x06, 0x3E,0x41,0x51,0x21,0x5E, 0x7F,0x09,0x19,0x29,0x46, 0x46,0x49,0x49,0x49,0x31,
  0x01,0x01,0x7F,0x01,0x01, 0x3F,0x40,0x40,0x40,0x3F, 0x1F,0x20,0x40,0x20,0x1F, 0x3F,0x40,0x38,0x40,0x3F,
  0x63,0x14,0x08,0x14,0x63, 0x07,0x08,0x70,0x08,0x07, 0x61,0x51,0x49,0x45,0x43, 0x00,0x7F,0x41,0x41,0x00,
  0x02,0x04,0x08,0x10,0x20, 0x00,0x41,0x41,0x7F,0x00, 0x04,0x02,0x01,0x02,0x04, 0x40,0x40,0x40,0x40,0x40,
  0x00,0x01,0x02,0x04,0x00, 0x20,0x54,0x54,0x54,0x78, 0x7F,0x48,0x44,0x44,0x38, 0x38,0x44,0x44,0x44,0x20,
  0x38,0x44,0x44,0x48,0x7F, 0x38,0x54,0x54,0x54,0x18, 0x08,0x7E,0x09,0x01,0x02, 0x0C,0x52,0x52,0x52,0x3E,
  0x7F,0x08,0x04,0x04,0x78, 0x00,0x44,0x7D,0x40,0x00, 0x20,0x40,0x44,0x3D,0x00, 0x7F,0x10,0x28,0x44,0x00,
  0x00,0x41,0x7F,0x40,0x00, 0x7C,0x04,0x18,0x04,0x78, 0x7C,0x08,0x04,0x04,0x78, 0x38,0x44,0x44,0x44,0x38,
  0x7C,0x14,0x14,0x14,0x08, 0x08,0x14,0x14,0x18,0x7C, 0x7C,0x08,0x04,0x04,0x08, 0x48,0x54,0x54,0x54,0x20,
  0x04,0x3F,0x44,0x40,0x20, 0x3C,0x40,0x40,0x20,0x7C, 0x1C,0x20,0x40,0x20,0x1C, 0x3C,0x40,0x30,0x40,0x3C,
  0x44,0x28,0x10,0x28,0x44, 0x0C,0x50,0x50,0x50,0x3C, 0x44,0x64,0x54,0x4C,0x44, 0x00,0x08,0x36,0x41,0x00,
  0x00,0x00,0x7F,0x00,0x00, 0x00,0x41,0x36,0x08,0x00, 0x10,0x08,0x08,0x10,0x08
};

// ==========================================
// Virtual Board State & HAL Callbacks
// ==========================================
namespace pop32sim {

static const int OLED_W = 128;
static const int OLED_H = 64;

struct SimState {
  int analogResolution = 12;
  int ultrasonicPin = -1;
  int ultrasonicCm = 100;
  int gripperServoCh = 1;
  int liftServoCh = 2;
  bool gripperColorSensor = true;

  int sensors10[9] = { 1020, 1020, 1020, 1020, 1020, 1020, 1020, 1020, 1020 };
  int knobRaw12 = 2095;
  int swA = 0;
  int swB = 0;
  int swOK = 0;

  int motorLastPow = 0;
  int m1 = 0, m2 = 0, m3 = 0, m4 = 0;
  double motorL = 0.0, motorR = 0.0;
  bool use4WD = false;

  int servos[6] = { -1, -1, -1, -1, -1, -1 };
  uint8_t digitalOut[64] = { 0 };

  uint8_t oledVRAM[OLED_W * OLED_H] = { 0 };
  int oledMode = 0;
  int oledTextSize = 1;
  int oledTextColor = 1;
  int oledCursorX = 0;
  int oledCursorY = 0;

  // Optional HAL hooks for custom simulators / renderers
  unsigned long (*onMillis)() = nullptr;
  void (*onDelayMs)(unsigned long ms) = nullptr;
  void (*onSound)(uint32_t freq, uint32_t ms) = nullptr;
  void (*onOledShow)(const uint8_t* vram) = nullptr;
  void (*onServo)(int ch, int angle) = nullptr;
  void (*onTick)() = nullptr;
};

inline SimState& state() {
  static SimState s;
  return s;
}

inline int32_t clampInt(int32_t v, int32_t lo, int32_t hi) {
  return (v < lo) ? lo : ((v > hi) ? hi : v);
}

inline void syncMotors() {
  SimState& s = state();
  if (s.use4WD) {
    s.motorL = (s.m1 + s.m2) * 0.5;
    s.motorR = (s.m3 + s.m4) * 0.5;
  } else {
    s.motorL = s.m1;
    s.motorR = s.m2;
  }
}

inline void applyMotorChannel(int ch, int pow) {
  SimState& s = state();
  const int p = (int)clampInt(pow, -100, 100);
  s.motorLastPow = p;
  const int c = (ch == 1234) ? 100 : ch;

  if (c == 1)        { s.m1 = p; }
  else if (c == 2)   { s.m2 = p; }
  else if (c == 3)   { s.use4WD = true; s.m3 = p; }
  else if (c == 4)   { s.use4WD = true; s.m4 = p; }
  else if (c == 12)  { s.m1 = p; s.m2 = p; }
  else if (c == 34)  { s.use4WD = true; s.m3 = p; s.m4 = p; }
  else if (c == 100) { s.m1 = p; s.m2 = p; s.m3 = p; s.m4 = p; }
  else if (c == 112) { s.use4WD = false; s.m1 = p;  s.m2 = -p; } // sr
  else if (c == 121) { s.use4WD = false; s.m1 = -p; s.m2 = p;  } // sl
  syncMotors();
}

inline int readRawByRes(int pinIndex, int resBits) {
  SimState& s = state();
  if (pinIndex == 9) {
    if (s.swOK) return 0;
    return (resBits == 12) ? s.knobRaw12 : ((s.knobRaw12 + 2) / 4);
  }
  if (pinIndex == s.ultrasonicPin) {
    const int32_t maxRaw = (resBits == 12) ? 4095 : 1023;
    return (int)clampInt((int32_t)((int64_t)s.ultrasonicCm * maxRaw / 100), 0, maxRaw);
  }
  if (pinIndex >= 0 && pinIndex < 9) {
    const int v10 = s.sensors10[pinIndex];
    if (resBits == 12) {
      return (int)clampInt((int32_t)((v10 * 4095L + 511L) / 1023L), 0, 4095);
    }
    return v10;
  }
  return (resBits == 12) ? 4080 : 1020;
}

inline void oledSetPixel(int x, int y, int on) {
  if (x < 0 || x >= OLED_W || y < 0 || y >= OLED_H) return;
  state().oledVRAM[y * OLED_W + x] = on ? 1 : 0;
}

inline void oledDrawTextAt(int px, int py, const char* text) {
  if (!text) return;
  SimState& s = state();
  const int sz = (int)clampInt(s.oledTextSize, 1, 4);
  const int charW = 6 * sz;
  const int charH = 8 * sz;
  const int fgOn = (s.oledTextColor != 0) ? 1 : 0;

  for (int i = 0; text[i] != '\0'; ++i) {
    const uint8_t ch = (uint8_t)text[i];
    const int cx = px + i * charW;

    for (int dy = 0; dy < charH; ++dy) {
      for (int dx = 0; dx < charW; ++dx) {
        oledSetPixel(cx + dx, py + dy, 0);
      }
    }
    if (!fgOn || ch < 32 || ch > 126) continue;

    const int glyphIdx = (ch - 32) * 5;
    for (int col = 0; col < 5; ++col) {
      const uint8_t bits = POP32_OLED_FONT_5X7[glyphIdx + col];
      if (!bits) continue;
      for (int row = 0; row < 7; ++row) {
        if ((bits & (1u << row)) != 0) {
          for (int sy = 0; sy < sz; ++sy) {
            for (int sx = 0; sx < sz; ++sx) {
              oledSetPixel(cx + col * sz + sx, py + row * sz + sy, 1);
            }
          }
        }
      }
    }
  }
}

inline void oledDrawBitmap(int xPos, int yPos, const uint8_t* bmp, int w, int h, int color, int bg = -1) {
  if (!bmp || w <= 0 || h <= 0) return;
  const int bytesPerRow = (w + 7) / 8;
  for (int row = 0; row < h; ++row) {
    for (int col = 0; col < w; ++col) {
      const uint8_t byteVal = bmp[row * bytesPerRow + (col >> 3)];
      const uint8_t mask = (uint8_t)(0x80u >> (col & 7));
      if ((byteVal & mask) != 0) {
        oledSetPixel(xPos + col, yPos + row, color ? 1 : 0);
      } else if (bg >= 0) {
        oledSetPixel(xPos + col, yPos + row, bg ? 1 : 0);
      }
    }
  }
}

} // namespace pop32sim

// ==========================================
// Timing & Math Utilities (when not on Arduino)
// ==========================================
#ifndef ARDUINO
inline unsigned long millis() {
  if (pop32sim::state().onMillis) return pop32sim::state().onMillis();
  static const auto t0 = std::chrono::steady_clock::now();
  const auto now = std::chrono::steady_clock::now();
  return (unsigned long)std::chrono::duration_cast<std::chrono::milliseconds>(now - t0).count();
}

inline void delay(unsigned long ms) {
  if (pop32sim::state().onDelayMs) {
    pop32sim::state().onDelayMs(ms);
    return;
  }
  std::this_thread::sleep_for(std::chrono::milliseconds(ms));
}

inline void delayMicroseconds(unsigned long us) {
  std::this_thread::sleep_for(std::chrono::microseconds(us));
}

template <typename T, typename A, typename B>
inline T constrain(T x, A lo, B hi) {
  if (x < (T)lo) return (T)lo;
  if (x > (T)hi) return (T)hi;
  return x;
}

inline long map(long x, long inMin, long inMax, long outMin, long outMax) {
  if (inMax == inMin) return outMin;
  return (x - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
}

inline long random(long maxVal) {
  return (maxVal <= 0) ? 0 : (std::rand() % maxVal);
}

inline long random(long minVal, long maxVal) {
  return (maxVal <= minVal) ? minVal : (minVal + (std::rand() % (maxVal - minVal)));
}
#endif

#ifndef sleep
  #define sleep(ms) delay(ms)
#endif
inline void delay_us(unsigned long us) { delayMicroseconds(us); }

// ==========================================
// OLED SSD1309 Simulator Class & Global Instance
// ==========================================
class OLED_SSD1309_Sim {
public:
  void begin() {
    clear();
    show();
  }

  void clear() {
    memset(pop32sim::state().oledVRAM, 0, sizeof(pop32sim::state().oledVRAM));
    pop32sim::state().oledCursorX = 0;
    pop32sim::state().oledCursorY = 0;
  }

  void fill(int c) {
    memset(pop32sim::state().oledVRAM, c ? 1 : 0, sizeof(pop32sim::state().oledVRAM));
  }

  void mode(int m)    { pop32sim::state().oledMode = m; }
  int  getmode() const { return pop32sim::state().oledMode; }

  void textSize(int s)    { pop32sim::state().oledTextSize = (s < 1) ? 1 : s; }
  void setTextSize(int s) { textSize(s); }

  void textColor(int c)    { pop32sim::state().oledTextColor = c; }
  void setTextColor(int c) { textColor(c); }

  void setCursor(int x, int y) {
    pop32sim::state().oledCursorX = x;
    pop32sim::state().oledCursorY = y;
  }

  void text(int row, int col, const char* fmt, ...) {
    char buf[128];
    va_list args;
    va_start(args, fmt);
    vsnprintf(buf, sizeof(buf), fmt ? fmt : "", args);
    va_end(args);

    const int sz = (pop32sim::state().oledTextSize < 1) ? 1 : pop32sim::state().oledTextSize;
    pop32sim::oledDrawTextAt(col * 6 * sz, row * 8 * sz, buf);
  }

  void print(const char* str) {
    if (!str) return;
    const int sz = (pop32sim::state().oledTextSize < 1) ? 1 : pop32sim::state().oledTextSize;
    pop32sim::oledDrawTextAt(pop32sim::state().oledCursorX, pop32sim::state().oledCursorY, str);
    pop32sim::state().oledCursorX += (int)strlen(str) * 6 * sz;
  }
  void print(int v)           { char b[24]; snprintf(b, sizeof(b), "%d", v); print(b); }
  void print(unsigned int v)  { char b[24]; snprintf(b, sizeof(b), "%u", v); print(b); }
  void print(long v)          { char b[24]; snprintf(b, sizeof(b), "%ld", v); print(b); }
  void print(unsigned long v) { char b[24]; snprintf(b, sizeof(b), "%lu", v); print(b); }
  void print(double v)        { char b[32]; snprintf(b, sizeof(b), "%.2f", v); print(b); }
  void print(char c)          { char b[2] = { c, '\0' }; print(b); }

  void println(const char* str = "") {
    const int sz = (pop32sim::state().oledTextSize < 1) ? 1 : pop32sim::state().oledTextSize;
    print(str);
    pop32sim::state().oledCursorX = 0;
    pop32sim::state().oledCursorY += 8 * sz;
  }
  void println(int v)           { char b[24]; snprintf(b, sizeof(b), "%d", v); println(b); }
  void println(unsigned int v)  { char b[24]; snprintf(b, sizeof(b), "%u", v); println(b); }
  void println(long v)          { char b[24]; snprintf(b, sizeof(b), "%ld", v); println(b); }
  void println(unsigned long v) { char b[24]; snprintf(b, sizeof(b), "%lu", v); println(b); }
  void println(double v)        { char b[32]; snprintf(b, sizeof(b), "%.2f", v); println(b); }
  void println(char c)          { char b[2] = { c, '\0' }; println(b); }

  void drawBitmap(int x, int y, const uint8_t* bmp, int w = 16, int h = 16, int color = 1, int bg = -1) {
    pop32sim::oledDrawBitmap(x, y, bmp, w, h, color, bg);
  }

  void show() {
    if (pop32sim::state().onOledShow) {
      pop32sim::state().onOledShow(pop32sim::state().oledVRAM);
    }
  }
};

static OLED_SSD1309_Sim oled;

// ==========================================
// Minimal Serial Stub (Desktop builds only)
// ==========================================
#ifndef ARDUINO
class Pop32SerialSim {
public:
  void begin(unsigned long) {}
  void print(const char* s)   { if (s) printf("%s", s); }
  void print(int v)           { printf("%d", v); }
  void print(unsigned int v)  { printf("%u", v); }
  void print(long v)          { printf("%ld", v); }
  void print(unsigned long v) { printf("%lu", v); }
  void print(double v)        { printf("%.2f", v); }
  void println(const char* s = "") { printf("%s\n", s ? s : ""); fflush(stdout); }
  void println(int v)           { printf("%d\n", v); fflush(stdout); }
  void println(unsigned int v)  { printf("%u\n", v); fflush(stdout); }
  void println(long v)          { printf("%ld\n", v); fflush(stdout); }
  void println(unsigned long v) { printf("%lu\n", v); fflush(stdout); }
  void println(double v)        { printf("%.2f\n", v); fflush(stdout); }
};
static Pop32SerialSim Serial;
#endif

// ==========================================
// Analog & Knob API (12-bit default, 10-bit supported)
// ==========================================
inline void analogReadResolution(int bits) {
  pop32sim::state().analogResolution = (bits == 10) ? 10 : 12;
}

inline int analogRead(int pin) {
  return pop32sim::readRawByRes(pin, pop32sim::state().analogResolution);
}

inline void analog10() { pop32sim::state().analogResolution = 10; }
inline int  analog10(int pinAN) {
  pop32sim::state().analogResolution = 10;
  return pop32sim::readRawByRes(pinAN, 10);
}

inline void analog12() { pop32sim::state().analogResolution = 12; }
inline int  analog12(int pinAN) {
  pop32sim::state().analogResolution = 12;
  return pop32sim::readRawByRes(pinAN, 12);
}

inline int analog() {
  return pop32sim::state().analogResolution;
}

inline int analog(int pinAN) {
  return pop32sim::readRawByRes(pinAN, pop32sim::state().analogResolution);
}

inline int analog(int pinAN, int32_t scale) {
  const int res = pop32sim::state().analogResolution;
  const int32_t raw = pop32sim::readRawByRes(pinAN, res);
  const int32_t maxRaw = (res == 12) ? 4095 : 1023;
  int32_t value = (int32_t)(((int64_t)raw * ((int64_t)scale + 1)) / maxRaw);
  if (value > scale) value = scale;
  return (int)value;
}

inline int analog(int pinAN, int32_t scaleMin, int32_t scaleMax) {
  const int res = pop32sim::state().analogResolution;
  int32_t value = pop32sim::readRawByRes(pinAN, res);
  const int32_t maxRaw = (res == 12) ? 4095 : 1023;

  if (scaleMax >= scaleMin) {
    int32_t denom = maxRaw / ((scaleMax + 1) - scaleMin);
    if (denom < 1) denom = 1;
    value = (value / denom) + scaleMin;
    if (value > scaleMax) value = scaleMax;
  } else {
    value = maxRaw - value;
    int32_t denom = maxRaw / ((scaleMin + 1) - scaleMax);
    if (denom < 1) denom = 1;
    value = (value / denom) + scaleMax;
    if (value > scaleMin) value = scaleMin;
  }
  return (int)value;
}

inline int knob() {
  const int res = pop32sim::state().analogResolution;
  const int raw9 = pop32sim::readRawByRes(9, res);
  if (res == 12) {
    return (raw9 > 95) ? (raw9 - 95) : 0;
  }
  return (raw9 > 23) ? (raw9 - 23) : 0;
}

inline int knob(int32_t scale) {
  const int res = pop32sim::state().analogResolution;
  const int32_t baseVal = knob();
  const int32_t maxKnob = (res == 12) ? 4000 : 1000;
  int32_t v = (int32_t)(((int64_t)baseVal * ((int64_t)scale + 1)) / maxKnob);
  if (v > scale) v = scale;
  return (int)v;
}

inline int knob(int32_t scaleCCW, int32_t scaleCW) {
  const int res = pop32sim::state().analogResolution;
  int32_t v = knob();
  const int32_t maxKnob = (res == 12) ? 4000 : 1000;

  if (scaleCW >= scaleCCW) {
    int32_t denom = maxKnob / ((scaleCW + 1) - scaleCCW);
    if (denom < 1) denom = 1;
    v = (v / denom) + scaleCCW;
    if (v > scaleCW) v = scaleCW;
  } else {
    v = maxKnob - v;
    int32_t denom = maxKnob / ((scaleCCW + 1) - scaleCW);
    if (denom < 1) denom = 1;
    v = (v / denom) + scaleCW;
    if (v > scaleCCW) v = scaleCCW;
  }
  return (int)v;
}

inline int KNOB() { return knob(); }
inline int KNOB(int32_t scale) { return knob(scale); }
inline int KNOB(int32_t scaleCCW, int32_t scaleCW) { return knob(scaleCCW, scaleCW); }

// ==========================================
// Switches & Blocking Wait Helpers
// ==========================================
inline int SW_OK() { return pop32sim::state().swOK ? 1 : 0; }
inline int sw_ok() { return SW_OK(); }
inline int sw_OK() { return SW_OK(); }
inline int SW_A()  { return pop32sim::state().swA ? 1 : 0; }
inline int SW_B()  { return pop32sim::state().swB ? 1 : 0; }

inline void _pop32SimTick() {
  if (pop32sim::state().onTick) pop32sim::state().onTick();
  delay(8);
}

inline void waitSW_OK() {
  while (!SW_OK()) _pop32SimTick();
  while (SW_OK())  _pop32SimTick();
}
inline void SW_OK_press() { waitSW_OK(); }
inline void sw_ok_press() { waitSW_OK(); }
inline void sw_OK_press() { waitSW_OK(); }

inline void waitSW_OK_bmp(int xPos = -1, int yPos = -1) {
  const int m = oled.getmode();
  const int x = (xPos >= 0) ? xPos : ((m == 2) ? 112 : ((m == 3) ? 48 : 0));
  const int y = (yPos >= 0) ? yPos : ((m == 1) ? 112 : ((m == 2) ? 48 : 0));
  int last = -1;
  while (!SW_OK()) {
    const int st = ((millis() & 0x0100u) == 0u) ? 0 : 1;
    if (st != last) {
      last = st;
      oled.drawBitmap(x, y, st == 0 ? bmpSWOKup : bmpSWOKdown, 16, 16, 1, 0);
      oled.show();
    }
    _pop32SimTick();
  }
  oled.drawBitmap(x, y, bmp16blank, 16, 16, 1, 0);
  oled.show();
  while (SW_OK()) _pop32SimTick();
}

inline void waitSW_A() {
  while (!SW_A()) _pop32SimTick();
  while (SW_A())  _pop32SimTick();
}

inline void waitSW_A_bmp(int xPos = 18, int yPos = 0) {
  int last = -1;
  while (!SW_A()) {
    const int st = ((millis() & 0x0100u) == 0u) ? 0 : 1;
    if (st != last) {
      last = st;
      oled.drawBitmap(xPos, yPos, st == 0 ? bmpSWAup : bmpSWAdown, 16, 16, 1, 0);
      oled.show();
    }
    _pop32SimTick();
  }
  oled.drawBitmap(xPos, yPos, bmp16blank, 16, 16, 1, 0);
  oled.show();
  while (SW_A()) _pop32SimTick();
}

inline void waitSW_B() {
  while (!SW_B()) _pop32SimTick();
  while (SW_B())  _pop32SimTick();
}

inline void waitSW_B_bmp(int xPos = 64, int yPos = 0) {
  int last = -1;
  while (!SW_B()) {
    const int st = ((millis() & 0x0100u) == 0u) ? 0 : 1;
    if (st != last) {
      last = st;
      oled.drawBitmap(xPos, yPos, st == 0 ? bmpSWBup : bmpSWBdown, 16, 16, 1, 0);
      oled.show();
    }
    _pop32SimTick();
  }
  oled.drawBitmap(xPos, yPos, bmp16blank, 16, 16, 1, 0);
  oled.show();
  while (SW_B()) _pop32SimTick();
}

inline void waitAnykey() {
  while (!SW_A() && !SW_B() && !SW_OK()) _pop32SimTick();
}

inline void waitAnykey_bmp(int ax = 18, int ay = 0, int bx = 64, int by = 0, int okx = 0, int oky = 0) {
  int last = -1;
  while (!SW_A() && !SW_B() && !SW_OK()) {
    const int st = ((millis() & 0x0100u) == 0u) ? 0 : 1;
    if (st != last) {
      last = st;
      oled.drawBitmap(ax, ay, st == 0 ? bmpSWAup : bmpSWAdown, 16, 16, 1, 0);
      oled.drawBitmap(bx, by, st == 0 ? bmpSWBup : bmpSWBdown, 16, 16, 1, 0);
      oled.drawBitmap(okx, oky, st == 0 ? bmpSWOKup : bmpSWOKdown, 16, 16, 1, 0);
      oled.show();
    }
    _pop32SimTick();
  }
  oled.drawBitmap(ax, ay, bmp16blank, 16, 16, 1, 0);
  oled.drawBitmap(bx, by, bmp16blank, 16, 16, 1, 0);
  oled.drawBitmap(okx, oky, bmp16blank, 16, 16, 1, 0);
  oled.show();
}

// ==========================================
// Sound, Digital I/O & Servo API
// ==========================================
inline void sound(uint32_t freq, uint32_t ms) {
  if (pop32sim::state().onSound) pop32sim::state().onSound(freq, ms);
  delay(ms);
}

inline void sound(int /*ch*/, uint32_t freq, uint32_t ms) {
  sound(freq, ms);
}

inline void beep() {
  sound(500, 100);
}

#ifndef ARDUINO
inline void pinMode(int, int) {}
inline int digitalRead(int p) {
  if (p == PC13) return pop32sim::state().swA ? 0 : 1;
  if (p == PB2)  return pop32sim::state().swB ? 1 : 0;
  if (p >= 0 && p < 64) return pop32sim::state().digitalOut[p] ? 1 : 0;
  return 0;
}
inline void digitalWrite(int p, int dat) {
  if (p >= 0 && p < 64) pop32sim::state().digitalOut[p] = dat ? 1 : 0;
}
#endif

inline int in(int p)          { return digitalRead(p); }
inline void out(int p, int d) { digitalWrite(p, d); }

inline void servo(int ch, int angle) {
  const int idx = ch - 1;
  if (idx >= 0 && idx < 6) {
    const int val = (angle == -1) ? -1 : (int)pop32sim::clampInt(angle, 0, 180);
    pop32sim::state().servos[idx] = val;
    if (pop32sim::state().onServo) pop32sim::state().onServo(ch, val);
  }
}

// ==========================================
// Motor Control API (2WD & 4WD)
// ==========================================
inline void motor(int ch, int pow) {
  pop32sim::applyMotorChannel(ch, pow);
}

inline void motor(int ch, int pow, int stepDelayMs) {
  const int target = (int)pop32sim::clampInt(pow, -100, 100);
  const int cur = pop32sim::state().motorLastPow;
  if (target >= cur) {
    for (int p = cur; p <= target; ++p) {
      pop32sim::applyMotorChannel(ch, p);
      if (stepDelayMs > 0) delay((unsigned long)stepDelayMs);
    }
  } else {
    for (int p = cur; p >= target; --p) {
      pop32sim::applyMotorChannel(ch, p);
      if (stepDelayMs > 0) delay((unsigned long)stepDelayMs);
    }
  }
  pop32sim::state().motorLastPow = target;
}

inline void motor(int p1, int p2, int p3, int p4) {
  pop32sim::SimState& s = pop32sim::state();
  s.use4WD = true;
  s.m1 = (int)pop32sim::clampInt(p1, -100, 100);
  s.m2 = (int)pop32sim::clampInt(p2, -100, 100);
  s.m3 = (int)pop32sim::clampInt(p3, -100, 100);
  s.m4 = (int)pop32sim::clampInt(p4, -100, 100);
  pop32sim::syncMotors();
}

inline void motor_stop(int ch = 100) {
  pop32sim::SimState& s = pop32sim::state();
  const int c = (ch == 1234) ? 100 : ch;
  if (c == 1)      s.m1 = 0;
  else if (c == 2) s.m2 = 0;
  else if (c == 3) s.m3 = 0;
  else if (c == 4) s.m4 = 0;
  else if (c == 12 || c == 112 || c == 121) { s.m1 = 0; s.m2 = 0; }
  else if (c == 34) { s.m3 = 0; s.m4 = 0; }
  else {
    s.m1 = s.m2 = s.m3 = s.m4 = 0;
    s.use4WD = false;
  }
  s.motorLastPow = 0;
  pop32sim::syncMotors();
}

inline void ao() { motor_stop(100); }
inline void AO() { motor_stop(100); }

// 2WD Motor Shortcuts
inline void fd(int spd)          { pop32sim::state().use4WD = false; motor(12, spd); }
inline void fd2(int s1, int s2)  { pop32sim::state().use4WD = false; motor(1, s1); motor(2, s2); }
inline void bk(int spd)          { pop32sim::state().use4WD = false; motor(12, -spd); }
inline void bk2(int s1, int s2)  { pop32sim::state().use4WD = false; motor(1, -s1); motor(2, -s2); }
inline void tl(int spd)          { pop32sim::state().use4WD = false; motor(1, 0); motor(2, spd); }
inline void tr(int spd)          { pop32sim::state().use4WD = false; motor(1, spd); motor(2, 0); }
inline void sl(int spd)          { pop32sim::state().use4WD = false; motor(121, spd); }
inline void sr(int spd)          { pop32sim::state().use4WD = false; motor(112, spd); }

// 4WD Motor Shortcuts
inline void FD(int spd)          { pop32sim::state().use4WD = true; motor(100, spd); }
inline void FD2(int s1, int s2)  { pop32sim::state().use4WD = true; motor(12, s1); motor(34, s2); }
inline void BK(int spd)          { pop32sim::state().use4WD = true; motor(100, -spd); }
inline void BK2(int s1, int s2)  { pop32sim::state().use4WD = true; motor(12, -s1); motor(34, -s2); }
inline void TL(int spd)          { pop32sim::state().use4WD = true; motor(12, 0); motor(34, spd); }
inline void TR(int spd)          { pop32sim::state().use4WD = true; motor(12, spd); motor(34, 0); }
inline void SL(int spd)          { pop32sim::state().use4WD = true; motor(12, -spd); motor(34, spd); }
inline void SR(int spd)          { pop32sim::state().use4WD = true; motor(12, spd); motor(34, -spd); }

#endif // POP32_SIM_H
```

---

### Usage

#### A. On a real INEX POP-32i (Arduino IDE / PlatformIO)
Place `RoboSIM_POP32.h` in your sketch folder (or `libraries/RoboSIM_POP32/`):

```cpp
#include <POP32.h>
#include "RoboSIM_POP32.h"

void setup() {
  track_set_mid(2000, 2000, 2000, 2000); // mid_L, mid_l, mid_r, mid_R
  beep();
  waitSW_OK_bmp();

  track_jc_cross(50, 450);
  ssr(50);
  track_jc_cross(80, 0);
  ao();
  sound(C_6, 120);
}

void loop() {}
```

#### B. Optional macros for `RoboSIM_POP32.h`
Define any of these **before** `#include "RoboSIM_POP32.h"`:
- `#define ROBOSIM_USE_EXTERN_MID` — bind `track_jc`/`ssr`/`ssl` directly to global `int mid_L, mid_l, mid_r, mid_R;` variables declared in your sketch.
- `#define ROBOSIM_USE_TCS34725` — route `getColor()` / `readColorR/G/B()` to a real `Adafruit_TCS34725 tcs;` instance over I²C.
- `#define ROBOSIM_PIN_LINE_L A2` (and `ROBOSIM_PIN_LINE_R`, `ROBOSIM_PIN_JC_L`, `ROBOSIM_PIN_JC_R`, `ROBOSIM_PIN_ULTRASONIC`) — remap sensor channels.
- `#define ROBOSIM_USE_SIM_HEADER` — force compiling against `POP32_Sim.h` (e.g., for desktop `g++ -std=c++11` testing via `pop32sim::state()`).

### Notes
- **Hardware abstraction**: `POP32_Sim.h` contains no STM32 register access (since the HTML simulates hardware in JavaScript). Hook `pop32sim::state()` callbacks (`onOledShow`, `onSound`, `onServo`, `onMillis`, `onDelayMs`, `onTick`) to connect it to a custom test runner or simulator backend.
- **Line-tracking safety**: `track_time`, `track_jc`, `ssr`, and `ssl` use wrap-safe `(millis() - tStart)` timing, `int32_t` PD math (preventing 16-bit overflow), and clamp turn speed to `[20, 100]` to prevent division by zero in `9000 / sp`.