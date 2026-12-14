# Virtual AVR Robot Simulation Environment

![Software-Preview.png](https://github.com/user-attachments/assets/9a1e58c7-ba00-45ac-ad17-7c09a427d040)

This project replaces the [C/C++ Robot Simulator v.130715](https://krumonrobot.blogspot.com/). 

The legacy software, built on .NET Framework 3.5, suffered from critical architectural flaws:
* **Frame-Dependent Physics:** The old simulator tied physical execution to the rendering frame rate. If the computer was under heavy load or the simulator window was minimized, the simulation would yield unstable, non-deterministic results (glitches).
* **Memory Leaks:** The legacy .NET infrastructure was prone to random memory leaks, causing complex code to fail or crash the software silently.

Tester: [alyachan000](https://github.com/alyachan000/robotics_2026/tree/master/flawless%20simulator)

## Architecture

The application is a single-page React robotics IDE and 2D physics simulator that pairs instruction-level ATmega328P emulation (`avr8js`) with rigid-body physics (`matter-js`).

### High-Level Stack

| Layer | Technology / Library | Responsibility |
| :--- | :--- | :--- |
| **UI & State** | React (`useState`, `useRef`, `useEffect`, `useCallback`), `lucide-react` | Multi-pane workspace, configuration forms, live DOM-ref HUD updates |
| **Code Editor** | `@monaco-editor/react` | C++ syntax-highlighted multi-tab `.ino` editor (`vs` / `vs-dark`) |
| **Remote Build** | `fetch` (`CROSS_COMPILER_ENDPOINT`) | Compiles combined sketches to Intel HEX (`board: "uno"`) |
| **MCU Emulation** | `avr8js` (`CPU`, `AVRTimer`, `AVRUSART`, `AVRIOPort`) | 16 MHz AVR instruction loop, timers, GPIO/PWM, UART, custom ADC hook |
| **Physics & Rendering** | `matter-js` (`Engine`, `Render`, `World`, `Query`, `Constraint`, `MouseConstraint`) | 2D zero-gravity arena, collisions, grasping constraints, custom canvas overlay |
| **Packaging & Persistence** | `jszip`, `localStorage` | `.zip` / `.json` workspace import/export and browser state caching |

### Component & Module Structure

The codebase is organized into six sections inside `App`:

1. **Constants & Defaults**
   - Clock & unit constants (`CPU_CLOCK_HZ = 16000000`, `CPU_CLOCK_MHZ = 16`, `BAUD_RATE = 115200`, `PIXELS_PER_CM = 1`, `PWM_IDLE_TIMEOUT_CYCLES = 40000`).
   - Collision filtering (`ROBOT_GROUP = -1`, `ROBOT_CATEGORY = 0x0002`) and ADC interrupt vector descriptor (`ADC_INTERRUPT`).
   - `DEFAULT_WORKSPACE_CONFIG` defining default spawn pose (`originX: 200`, `originY: 250`, `originYaw: 0`), chassis dimensions (`50 × 30`), and a differential-drive two-motor layout.
2. **Utilities & AVR Hardware Abstraction**
   - `safeStorageGet` / `safeStorageSet` / `safeStorageRemove` for resilient `localStorage` access.
   - `loadHex`: Intel HEX parser supporting record types `0x00`, `0x01`, `0x02`, `0x03`, `0x04`, and `0x05` with checksum, boundary, and conflict validation.
   - GPIO & PWM subsystem (`gpioByCPU` `WeakMap`, `resolveArduinoPin`, `initializeGPIO`, `capturePWMDuties`, `getPinState`, `isPinInput`, `getPinPWM`, `setExternalPin`, `setCPUWriteHook`).
   - Color conversion (`parseSerializedColor`, `parseColorToRGB`, `getOppositeColor`) and `releaseEndEffectorState`.
3. **Canvas Rendering Helpers**
   - Invoked via `Matter.Render`'s `afterRender` event (`renderRobotAssembly`).
   - Draws chassis grid/heading arrow and peripheral overlays via `renderEndEffector`, `renderOpticalBeam`, `renderUltrasonicSensor`, `renderRGBSensor`, and `renderGenericPeripheral`.
4. **Simulation Logic Helpers**
   - Per-frame hardware drivers (`processActuator`, `processOpticalSensor`, `processUltrasonicSensor`, `processEndEffector`).
5. **UI Subcomponents**
   - `Resizer`, `NumberInput`, `SourceEditor`, `TelemetryConsole`, `PhysicsViewport`, `AnalogPinSelect`, `HardwareConfig`, `EnvironmentConfig`, and `OdometryPanel`.
6. **Main Controller (`App`)**
   - Coordinates compilation (`flashAndExecute`), virtual CPU initialization (`initializeVirtualCPU`), frame synchronization (`executeFrame` / `idleLoop`), Matter.js scene construction (`rebuildKinematicChain`, `rebuildScenePhysics`), and project I/O.

### Runtime Execution & Data Flow

```text
[SourceEditor Tabs]
        │  POST { sketch, board: "uno" }
        ▼
[CROSS_COMPILER_ENDPOINT] ──► Intel HEX ──► loadHex() ──► 32 KB Flash (Uint16Array(16384))
                                                                │
   ┌────────────────────────────────────────────────────────────┘
   ▼
[executeFrame (requestAnimationFrame)]
   ├─ 1. Time Slice: delta capped at 20 ms -> targetCycle = frameStartCycle + floor(cappedDelta * 16000)
   ├─ 2. Sensor Sampling: updateAnalogSensors() populates ADC channels & external digital input pins
   ├─ 3. AVR CPU Loop: avrInstruction(cpu) + cpu.tick()
   │     ├─ Bounded by 8 ms wall-clock budget (checked every 4096 instructions)
   │     └─ Ultrasonic echo pins updated every 16 instructions
   ├─ 4. Pin Duty & UART: capturePWMDuties(cpu); flush serialBytes -> uartConsoleRef
   ├─ 5. Actuators & End Effectors:
   │     ├─ processActuator() -> Matter.Body.applyForce + smoothed Matter.Body.rotate
   │     └─ processEndEffector() -> Matter.Query.collides + dual Matter.Constraint lock/release
   ├─ 6. Lock-Step Physics: Matter.Engine.update(engine, simulatedDelta)
   └─ 7. Render & HUD: Matter afterUpdate -> uiRefs DOM updates; afterRender -> renderRobotAssembly()
```

#### Key Architectural Decisions
- **Lock-Step Simulated Time**: `Matter.Engine.update` advances by `simulatedDelta = ((cpu.cycles - frameStartCycle) * 1000) / CPU_CLOCK_HZ` rather than raw wall time, keeping MCU timers and physics motion synchronized even if the 8 ms CPU budget truncates a frame.
- **Zero-React-Re-Render Telemetry**: `uiRefs.current` (`hud`, `pins`, `arena`) mutates DOM node text, input values, and classes directly inside `executeFrame` and `afterUpdate` instead of triggering React state updates every animation frame.
- **Dual Physics Loop**: When stopped (`!isRunningRef.current`), `idleLoop` ticks `Matter.Engine.update` (delta capped at `32 ms`) so users can drag the robot and rigid bodies via `Matter.MouseConstraint`.
- **Offscreen Background Sampling**: Uploaded background images are rendered centered onto a hidden 2D canvas (`willReadFrequently: true`) to read `ImageData` RGBA values for optical/RGB sensors without touching the Matter.js display canvas.

## Features

### Multi-Tab Arduino Sketch Editor
- **Monaco C++ Editor**: Supports multi-tab sketches (`main.ino` default; `+` creates `sketchN.ino`; `X` closes tabs down to a minimum of 1).
- **Combined Build**: Concatenates all open tabs in order when compiling.
- **Adaptive Theme**: Automatically toggles between `vs` and `vs-dark` based on `prefers-color-scheme: dark`.
- **Auto-Persistence**: Persists tabs and active tab ID to `localStorage` (`editor-tabs`, `editor-active-tab`).

### Remote Compilation & Virtual Board Execution
- **Build Integration**: Submits code to `window.__COMPILER_ENDPOINT__ || 'http://localhost:8080/build'` with a 30-second `AbortController` timeout.
- **Cancellation & Lifecycle Control**:
  - `Upload` (`flashAndExecute`): Compiles and starts the virtual board.
  - `Stop` (`haltSimulation`): Aborts pending compilation, cancels animation frames, releases all held gripper constraints, zeros body velocities/forces, and clears pin indicator highlights.
  - `Reset` (`hardResetSimulation`): Halts simulation, clears the Serial console, rebuilds scene entities from saved workspace configuration, resets `PORTB` HUD, and restores the robot to `originX`, `originY`, `originYaw`.

### Telemetry & Serial Monitor (`TelemetryConsole`)
- **Output Log**: Records compilation status, build errors, map/project load warnings, and lifecycle events.
- **Serial 115200 Console**:
  - Streams UTF-8 bytes from `AVRUSART` (`usart0Config`), normalizing `\r\n` and `\r` to `\n`.
  - Validates the firmware's configured `UCSR0A` (`U2X0`) and `UBRR0` registers against `115200` baud (ignores bytes if mismatch exceeds 5%).
  - Rolling cap trims text beyond 50,000 characters back to the latest 40,000 characters.

### Interactive 2D Physics Arena (`PhysicsViewport`)
- **Scale & Solver**: `1 px = 1 cm`, zero vertical gravity (`gravity.y = 0`), `16` position iterations and `16` velocity iterations, and dynamic `20 px`-thick perimeter walls managed by a `ResizeObserver`.
- **Background Map Support**: Import any image (`image/*`) as a floor mat/line-following track (cached in `localStorage` under `environment-map-cache`) or clear it back to the default dot grid.
- **Interactive Dragging**: Drag the robot or scene objects with the mouse (`Matter.MouseConstraint`). Dragging while stopped updates the saved robot origin or entity coordinates/angle in workspace config.
- **Custom Overlay Visualizations**:
  - Chassis 10 px grid and forward heading arrow (rendered in inverted contrast color via `getOppositeColor`).
  - Dynamic IR LED cone (`45°` spread, 9 rays up to `80 px`) and glow halo clipped by physical bodies and dark map pixels (`luminance < 128`).
  - Ultrasonic raycast line truncated to last measured hit distance.
  - Gripper lock tether line (`20 px`) when grasping an object.

### Workspace Configuration Panels
- **Hardware Tab (`HardwareConfig`)**: Configure chassis color/width/height and add, rename, recolor, reposition (`X`, `Y`, `°`), rewire, or delete peripherals.
- **Environment Tab (`EnvironmentConfig`)**: Create rectangular rigid bodies with configurable dimensions (`W`, `H`), color, pose (`X`, `Y`, `°`), `Static` toggle, and `Grasp` (`isGraspable`) toggle (disabled when `Static`). Pose inputs update live during simulation when not focused.
- **Odometry Tab (`OdometryPanel`)**:
  - Displays live `PORTB` 8-bit binary register, robot `X`, `Y`, and normalized `YAW` (`0.00°–359.99°`).
  - **Position Override**: Teleports the robot to user-entered `X`, `Y`, `°`, resets velocities/forces, and saves the pose as the new default origin.

### Resizable Layout, Import/Export & Factory Defaults
- **Resizable Split Panes**: Drag horizontal and vertical dividers (`Resizer`, clamped between `15%` and `85%`) to resize editor, console, viewport, and configuration panes.
- **Export (`arduino_project.zip`)**: Packages `code/*.ino`, `environment/map.<ext>` (if loaded), and `workspace.json` (`originX`, `originY`, `originYaw`, `hardwareConfig`, `sceneEntities`).
- **Import**: Supports both `.zip` project archives (restoring code tabs, map image, hardware, scene bodies, and origin) and `.json` workspace configuration files.
- **Defaults (`restoreFactoryDefaults`)**: Resets tabs to a clean `main.ino`, clears `editor-tabs` / `editor-active-tab`, restores `DEFAULT_WORKSPACE_CONFIG`, and repositions the robot to `(200, 250, 0°)`.

## Hardwares

### Virtual Microcontroller: ATmega328P (Arduino Uno)

| Subsystem | Implementation Details |
| :--- | :--- |
| **CPU & Clock** | `avr8js` `CPU` running at `16 MHz` (`CPU_CLOCK_HZ = 16000000`) |
| **Flash Memory** | `32 KB` (`Uint16Array(16384)` / 32,768 bytes), unfilled words initialized to `0xff` |
| **Timers** | `AVRTimer` instances for Timer 0 (`timer0Config`), Timer 1 (`timer1Config`), Timer 2 (`timer2Config`) |
| **GPIO Ports** | `portDConfig` (`D0`–`D7`, PIN `0x29`, DDR `0x2A`), `portBConfig` (`D8`–`D13`, PIN `0x23`, DDR `0x24`, PORTB `0x25`), `portCConfig` (`A0`–`A5` / pins `14`–`19`, PIN `0x26`, DDR `0x27`) |
| **PWM Metering** | Edge-triggered cycle timing per pin (`PWM_IDLE_TIMEOUT_CYCLES = 40000` cycles = `2.5 ms`); computes `0–255` duty cycle (`round((lastHighCycles / lastPeriod) * 255)`) |
| **ADC** | Custom write hook on `ADCSRA` (`0x7A`): reads `ADMUX` (`0x7C`) channel `0–7` and `ADLAR` (`0x20`), respects `ADEN` (`0x80`) & `ADSC` (`0x40`), outputs 10-bit values (`0–1023`) to `ADCL` (`0x78`) / `ADCH` (`0x79`), triggers `ADC_INTERRUPT` (`0x2a`) |
| **USART0** | `AVRUSART` (`usart0Config`), `115200` baud (`±5%` tolerance checked via `UCSR0A` `0xC0` and `UBRR0` `0xC4`/`0xC5`) |

### Robot Chassis (`base_link`)

| Property | Specification |
| :--- | :--- |
| **Geometry** | Rectangular rigid body (`baseLinkW` × `baseLinkH`, min `10 × 10`, default `50 × 30` px/cm) |
| **Default Color** | `#60a5fa` (`DEFAULT_COLORS.base_link`) |
| **Default Spawn** | `X = 200`, `Y = 250`, `Yaw = 0 rad` |
| **Compound Body Physics** | Created via `Matter.Body.create` combining chassis + all peripheral hitboxes; `frictionAir = 0.1`, `Inertia = Infinity`, `collisionFilter = { group: -1, category: 0x0002, mask: 0xffffffff }` |
| **Default Peripherals** | `Left Motor` (`dc_motor`, PWM `D9`, DIR `D7`, offset `(0, -18)`) and `Right Motor` (`dc_motor`, PWM `D10`, DIR `D4`, offset `(0, 18)`) |

### Supported Peripherals (`PART_OPTIONS`)

All peripherals support customizable `name`, `color`, mounting `offsetX`, `offsetY` (cm/px from chassis center), and `angle` (degrees).

#### DC Motor (`dc_motor` / `DC MOTOR`)
- **Pins**: `pin` (PWM speed `0–19`, default `9`), `directionPin` (digital polarity `0–19`, default `7`).
- **Hitbox**: `14 × 6` colliding sub-body (`density: 1e-9`); default color `#1e293b`.
- **Behavior**:
  - Reads metered PWM (`0–255` -> `power = pwmVal / 255.0`); `HIGH` on `directionPin` negates `power`.
  - Applies local force `(cos(angle) * power, sin(angle) * power)` scaled by `0.0005` via `Matter.Body.applyForce`.
  - Computes torque `(localX * forceY - localY * forceX) * 0.0032` around the compound body's center of mass and applies exponentially smoothed rotation (`Matter.Body.rotate`) with air damping.
- **Status Indicator**: Emerald (forward), Rose (reverse), muted gray (idle); opacity scales (`0.4–1.0`) with magnitude.

#### Ultrasonic Sensor (`ultrasonic_sensor` / `ULTRASONIC SENSOR`)
- **Pins**: `triggerPin` (`0–19`, default `3`), `echoPin` (`0–19`, default `2`).
- **Configuration**: `range` (max distance in cm/px, default `400`, clamped `>= 0`); default offset `(25, 0)`, color `#f87171`.
- **Hitbox**: `6 × 12` non-colliding sensor (`isSensor: true`).
- **Behavior**:
  - Falling edge (`HIGH` -> `LOW`) on `triggerPin` triggers a `2 px`-step raycast up to `range` against physical bodies and arena walls (ignores background map image).
  - Schedules echo pulse after `250 µs` (`250 * 16` cycles) transducer delay for duration `(hitDist / PIXELS_PER_CM) * 58 µs` (`58 * 16` cycles/cm), driving `echoPin` `HIGH` (polled every 16 CPU cycles).
- **Status Indicator**: Rose while echoing, muted gray otherwise.

#### IR LED Sensor (`ir_led_sensor` / `IR LED SENSOR`)
- **Pins**: `ledPin` (`-1` Always On or `0–19`, default `-1`), `pin` (analog `A0–A5` or digital `0–19`, default `14` / `A0`).
- **Hitbox**: `6 × 6` non-colliding sensor (`isSensor: true`); default offset `(25, 0)`, color `#c084fc`.
- **Behavior**:
  - Computes `ledIntensity` (`0.0–1.0`) from PWM duty cycle or digital state on `ledPin` (or falls back to `pin` if `< 14` and `ledPin` is unset; `1.0` when Always On).
  - Raycasts `2..30 px` (`2 px` steps) against physical bodies; if hit, samples body `fillStyle` luminance (`0.299R + 0.587G + 0.114B`). Otherwise samples background map pixel at a `15 px` focal point ahead (defaults to `1023` white if unmapped or transparent `a < 16`).
  - Outputs `round(rawReflectance * intensity)` (`0–1023`) to ADC channel (`A0–A5`), dynamically re-evaluating LED intensity on ADC conversion start (`ADCSRA`), and drives digital input pins (`isPinInput` & `pin !== controlPin`) `HIGH` when `>= 512`.
- **Status Indicator**: Purple with opacity scaled (`0.35–1.0`) by LED intensity.

#### Gripper (`grabber` / `GRIPPER`)
- **Pins**: `pin` (`0–19`, default `5`).
- **Hitbox**: `10 × 8` colliding sub-body (`density: 1e-9`); default offset `(25, 0)`, color `#22d3ee`.
- **Behavior**:
  - Rising edge (`LOW` -> `HIGH`) casts a `20 × 20` rotated probe `20 px` ahead along the gripper's angle against non-static bodies marked `isGraspable` that are not already held.
  - Selects the nearest colliding target, clears `ROBOT_CATEGORY` (`0x0002`) from the target's `collisionFilter.mask` (preventing self-collision with the robot while retaining object-to-object collisions), and locks both translation and rotation using two `Matter.Constraint` links (`stiffness: 0.9`, `damping: 0.05`, `length: 0`) attached at the gripper tip and base.
  - Falling edge (`HIGH` -> `LOW`) or peripheral/object removal/stop/reset removes constraints and restores the original `collisionFilter`.
- **Status Indicator**: Violet (holding target), Yellow (`HIGH` / empty), muted gray (`LOW`).

#### RGB Sensor (`rgb_sensor` / `RGB SENSOR`)
- **Pins**: `pinR` (default `14` / `A0`), `pinG` (default `15` / `A1`), `pinB` (default `16` / `A2`) — UI selector restricted to `A0–A5` via `AnalogPinSelect`.
- **Hitbox**: `8 × 10` non-colliding sensor (`isSensor: true`); default offset `(25, 0)`, color `#fbbf24`.
- **Behavior**:
  - Raycasts `2..15 px` (`2 px` steps) against physical bodies; if hit, parses the body's `fillStyle` RGB. Otherwise samples the background map pixel at a `15 px` focal point ahead (defaults to `1023, 1023, 1023` if unmapped or `a < 16`).
  - Maps each `0–255` channel to `0–1023` on its assigned ADC channel (and drives digital input pins `0–13` `HIGH` if `>= 512`).
- **Status Indicator**: None (rendered with RGB diode dots on the canvas instead of a sidebar status LED).

### Scene Entities (Environment Rigid Bodies)

| Property | Default / Range | Behavior |
| :--- | :--- | :--- |
| **Geometry** | Rectangular `Matter.Bodies.rectangle`, `W` × `H` (min `5 × 5`, default `40 × 40`) | `friction: 0.5`, `restitution: 0.2`; default spawn `(300, 300, 0°)` |
| **Static Mode** | `isStatic` boolean (default `false`) | Static bodies remain fixed, default to `#64748b`, and force `isGraspable = false` |
| **Graspable Mode** | `isGraspable` boolean (default `true` on dynamic bodies) | Allows `grabber` peripherals to lock and carry dynamic bodies (default color `#c084fc`) |
| **Arena Boundaries** | 4 static perimeter rectangles (`20 px` thick) | Automatically rebuilt on viewport resize via `ResizeObserver` |
