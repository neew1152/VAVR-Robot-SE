# VAVR-Robot-SE Extension API Contract

Extensions are lazy-loaded from `src/Extensions/**/*.jsx` by `App.jsx` (Vite `import.meta.glob`) and wrapped in a React ErrorBoundary (runtime/load errors discard the extension silently).

## Exports
- Default export (or named `Extension`): React component receiving `uiProps`.
- `export const extensionType = 'plugin' | 'overlay' | 'ui';`
  - `'plugin'` / `'overlay'`: mounts alongside the active UI (all load). Use this for add-ons/mods.
  - `'ui'` (default): replaces `BasicFallbackUI` (only the alphabetically first valid `'ui'` extension renders).

## Available Frontend Stack
- React (`useState`, `useEffect`, `useRef`, `useCallback`), Tailwind CSS (dark/light classes)
- `@monaco-editor/react` (shared Monaco singleton accessible via `loader.init()`)
- Endpoints: `window.__COMPILER_ENDPOINT__` (default `http://localhost:8080/build`), optional `window.__LSP_ENDPOINT__` (default `ws://localhost:8080/lsp`).
- Do NOT assume extra npm packages unless explicitly listed by the user.

## `uiProps` Reference
- **Simulation:** `isRunning: boolean`, `onUpload()`, `onStop()`, `onReset()`
- **Project I/O:** `onImportProject(e)` (.zip), `onImportWorkspaceConfig(e)` (.json), `onExportProject()`, `onRestoreDefaults()`
- **Editor Tabs:**
  - `tabs: Array<{ id: string, name: string, content: string }>`
  - `currentTab: { id: string, name: string, content: string }`
  - `onSelectTab(tabId)`, `onAddTab()`, `onCloseTab(tabId)`, `onRenameTab(tabId, rawName)`
  - `onEditorChange(newContent)` (updates `currentTab` only)
- **Logs & Serial:** `runtimeLogs: string[]`, `onClearLogs()`, `runtimeLogRef`, `uartConsoleRef` (115200 baud text DOM element)
- **Viewport / Map:** `sceneRef` (Matter.js canvas mount ref), `environmentMap: string | null` (data URL), `onImportMap(e)`, `onClearMap()`
- **Hardware (`hardwareConfig`):**
  - Shape: `{ baseLinkW, baseLinkH, baseLinkColor, peripherals: Peripheral[] }`
  - `updateBaseLink(key, value)`, `addPeripheral(type)`, `updatePeripheral(id, key, value)`, `removePeripheral(id)`
  - Pins: `0–13` digital (`D0–D13`), `14–19` analog (`A0–A5`), `ledPin: -1` = Always On.
  - Peripheral types & fields:
    - `'dc_motor'`: `id, name, pin, directionPin, offsetX, offsetY, angle, color`
    - `'ultrasonic_sensor'`: `id, name, triggerPin, echoPin, range, offsetX, offsetY, angle, color`
    - `'ir_led_sensor'`: `id, name, pin, ledPin, measureMode ('surface'|'object'), offsetX, offsetY, angle, color`
    - `'grabber'`: `id, name, pin, offsetX, offsetY, angle, color`
    - `'rgb_sensor'`: `id, name, pinR, pinG, pinB, measureMode ('surface'|'object'), offsetX, offsetY, angle, color`
- **Arena Entities (`sceneEntities`):**
  - Shape: `Array<{ id, name, x, y, w, h, isStatic, isGraspable, angle, color }>`
  - `addSceneEntity()`, `removeSceneEntity(id)`, `updateSceneEntity(id, key, value)`, `getEntityPose(entity) -> { x, y, angleDeg }`
- **Odometry:** `poseInputs: { x, y, yaw }`, `setPoseInputs(next)`, `onApplyPoseOverride()`
- **Direct DOM Refs (`uiRefs.current` — for `'ui'` extensions; avoid mutating in `'plugin'`):**
  - `hud: { portb, x, y, yaw }`, `pins: { [peripheralId]: el }`, `arena: { ['x-'| 'y-' | 'ang-'] + entityId: inputEl }`

## Rules for `'plugin'` Extensions
- Never overwrite `sceneRef`, `runtimeLogRef`, `uartConsoleRef`, or `uiRefs` (they belong to the active UI).
- If adding a floating widget, use a clean fixed position and high `z-index` (note: `ArduinoLspExtension.jsx` sits at `bottom-1.5 right-1.5 z-50`).
- Not exposed: `avr8js` CPU instance, `Matter.js` engine/bodies, custom sensor/actuator simulation, custom canvas draw hooks, or `server/Server.js` internals.