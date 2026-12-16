## 2026-12-16 — Dedicated `WorkspaceUI.jsx` Extraction

### Summary
Extracted all React UI presentation components, layout split-resizers, inline tab-renaming UI state, and dark theme styling constants into a single `src/WorkspaceUI.jsx` file to keep `src/App.jsx` lean and focused on simulation logic.

### Completed Changes
- **Single-File UI Module (`src/WorkspaceUI.jsx`):**
  - Moved UI primitives (`Resizer`, `NumberInput`, `ColorSwatch`, `ItemCard`), `TopToolbar`, `EditorPane`, `ConsolePane`, `ViewportPane`, and `Hardware` / `Environment` / `Odometry` configuration panels out of `App.jsx`.
  - Encapsulated pure UI layout state (`leftWidth`, `editorHeight`, `canvasHeight`, `dragCursor`, `activeTab`, and inline tab-rename input state) inside `WorkspaceUI.jsx`, including safe `Escape` cancellation without triggering blur commits.
  - Exported shared `getMeasureMode` and `sanitizeTabFileName` helpers cleanly with zero circular dependencies.
- **Streamlined Controller (`src/App.jsx`):**
  - Removed all JSX layout markup, `@monaco-editor/react`, and `lucide-react` imports from `App.jsx`.
  - Preserved direct DOM ref wiring (`uiRefs`, `sceneRef`, `runtimeLogRef`, `uartConsoleRef`) so 60 FPS Matter.js and AVR8js updates run without React re-render overhead.

---

## 2026-12-16 — Editor Tab Renaming & Modern Dark IDE UI Overhaul

### Summary
Added inline sketch tab renaming in the code editor and redesigned the simulator workspace into a cohesive, modern dark-themed IDE interface.

### Completed Changes
- **Inline Editor Tab Renaming:**
  - Double-click any sketch tab (or click the hover pencil icon) to rename files inline.
  - Supports `Enter` and `Blur` to save, `Escape` to cancel, automatic `.ino` extension fallback when no extension is typed, filename sanitization, and automatic collision numbering for duplicate tab names.
  - Renamed tab filenames persist automatically in `localStorage` and `.zip` project exports.
- **Modern Dark IDE Theme:**
  - Unified workspace surfaces around a deep `zinc-950` / `zinc-900` dark palette with subtle borders, glowing active pin indicators, and indigo accent highlights.
  - Redesigned the top toolbar with brand identity, live simulation status badge (`Running` / `Idle`), and tactile action buttons.
  - Upgraded Hardware, Environment, and Odometry configuration panels with structured cards, color-coded peripheral badges, styled form inputs, telemetry readout tiles, and quick console clear actions.
  - Locked Monaco Editor to `vs-dark` with refined typography, padding, and active-line highlighting.

---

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
