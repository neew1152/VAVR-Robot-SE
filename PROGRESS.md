## 2026-12-16 — Surface & Object Target Modes for Optical Sensors

### Summary
Added a configurable `measureMode` (`surface` / `object`) for **IR LED** and **RGB** sensors so users can cleanly separate downward floor sensing from forward-facing object detection.

### Completed Changes
- **Hardware Configuration UI:** Added a **Target** (`Surface` / `Object`) selector to both `ir_led_sensor` and `rgb_sensor` peripheral cards, defaulting to `surface`.
- **Sensor Sampling Separation:**
  - `surface` mode samples environment map pixels directly beneath `(offsetX, offsetY)` and ignores rigid bodies.
  - `object` mode raycasts forward (`0–30 px`) along the sensor's `angle` against non-sensor rigid bodies and returns `0` (`analogRead = 0`, `digitalRead = LOW`) when no object is in range.
- **Viewport Rendering:**
  - `surface` mode draws a downward radial LED spot glow (IR) or border highlight (RGB) directly at the sensor mount.
  - `object` mode draws a directional forward beam (IR) or dashed range indicator (RGB) that clips on physical objects.
- **Persistence:** `measureMode` is preserved across `localStorage`, workspace JSON imports/exports, and `.zip` project archives.

### Next Steps
- [ ] Add a configurable **Range** input for `object` mode on IR LED and RGB sensors.
- [ ] Support ambient/background noise or distance attenuation for `object` mode reflectance.
