import React, { useState, useRef, useEffect, useCallback } from 'react';
import Editor from '@monaco-editor/react';
import JSZip from 'jszip';
import Matter from 'matter-js';
import {
  CPU, avrInstruction, AVRTimer, timer0Config, timer1Config, timer2Config,
  AVRUSART, usart0Config, AVRIOPort, portBConfig, portCConfig, portDConfig, PinState
} from 'avr8js';

// Lazy dynamic discovery: supports any .jsx file in src/Extensions/ without static import coupling
const extensionLoaders = import.meta.glob('./Extensions/**/*.jsx');
const extensionEntries = Object.entries(extensionLoaders).sort(([a], [b]) => a.localeCompare(b));

// ==========================================
// 1. CONSTANTS & DEFAULTS
// ==========================================

const PIXELS_PER_CM = 1;
const CPU_CLOCK_HZ = 16000000;
const CPU_CLOCK_MHZ = 16;
const BAUD_RATE = 115200;
const PWM_IDLE_TIMEOUT_CYCLES = 40000;
const ROBOT_GROUP = -1;
const ROBOT_CATEGORY = 0x0002;
const OBJECT_SENSOR_RANGE = 30;

const ADC_INTERRUPT = {
  address: 0x2a,
  flagRegister: 0x7a,
  flagMask: 0x10,
  enableRegister: 0x7a,
  enableMask: 0x08,
};

const PART_LABELS = {
  dc_motor: 'DC Motor',
  ultrasonic_sensor: 'Ultrasonic Sensor',
  ir_led_sensor: 'IR LED Sensor',
  grabber: 'Gripper',
  rgb_sensor: 'RGB Sensor'
};

const DEFAULT_COLORS = {
  base_link: '#60a5fa',
  dc_motor: '#1e293b',
  ultrasonic_sensor: '#f87171',
  ir_led_sensor: '#c084fc',
  grabber: '#22d3ee',
  rgb_sensor: '#fbbf24',
  static_body: '#64748b',
  dynamic_body: '#c084fc'
};

const generateId = () => Math.random().toString(36).substring(2, 11);
const pinLabel = (i) => (i === 0 ? 'D0 (RX)' : i === 1 ? 'D1 (TX)' : i >= 14 ? `A${i - 14}` : `D${i}`);
const getMeasureMode = (part) => (part?.measureMode === 'object' ? 'object' : 'surface');

const sanitizeTabFileName = (rawName, fallbackName, existingNames = new Set()) => {
  let cleaned = String(rawName ?? '').trim().replace(/[\\/:*?"<>|]/g, '_');
  if (!cleaned) return fallbackName;
  if (!cleaned.includes('.')) cleaned = `${cleaned}.ino`;
  if (!existingNames.has(cleaned)) return cleaned;

  const dotIdx = cleaned.lastIndexOf('.');
  const base = dotIdx > 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const ext = dotIdx > 0 ? cleaned.slice(dotIdx) : '';
  let suffix = 1;
  while (existingNames.has(`${base}_${suffix}${ext}`)) suffix += 1;
  return `${base}_${suffix}${ext}`;
};

const DEFAULT_WORKSPACE_CONFIG = {
  originX: 200,
  originY: 250,
  originYaw: 0,
  hardwareConfig: {
    baseLinkW: 50,
    baseLinkH: 30,
    baseLinkColor: DEFAULT_COLORS.base_link,
    peripherals: [
      { id: 'default_left_motor', type: 'dc_motor', name: 'Left Motor', pin: 9, directionPin: 7, offsetX: 0, offsetY: -18, angle: 0, color: DEFAULT_COLORS.dc_motor },
      { id: 'default_right_motor', type: 'dc_motor', name: 'Right Motor', pin: 10, directionPin: 4, offsetX: 0, offsetY: 18, angle: 0, color: DEFAULT_COLORS.dc_motor }
    ]
  },
  sceneEntities: []
};

const defaultSourceCode = `void setup() {\n\n}\n\nvoid loop() {\n\n}`;

// ==========================================
// 2. EXTENSION ISOLATION & CONCISE FALLBACK UI
// ==========================================

class ExtensionBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err) {
    console.warn(`[Extensions] Discarded "${this.props.extName}" after render error:`, err);
    this.props.onDiscard?.(this.props.extId, this.props.extName, err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const B_INP = 'bg-transparent border-b border-stone-400 dark:border-stone-600 outline-none text-[11px] text-center px-0.5';
const B_BTN = 'px-2 py-0.5 rounded border border-stone-300 dark:border-stone-700 hover:bg-stone-200 dark:hover:bg-stone-800 disabled:opacity-40';
const B_PIN_OPTS = Array.from({ length: 20 }, (_, i) => <option key={i} value={i}>{pinLabel(i)}</option>);

const BasicNumInput = ({ value, onChange, className = 'w-10' }) => {
  const [text, setText] = useState(String(value ?? ''));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(String(value ?? '')); }, [value, focused]);
  const commit = (raw, fin) => {
    if (!fin && (raw === '' || raw === '-' || raw.endsWith('.') || raw.endsWith('.0'))) return;
    const n = fin ? parseFloat(raw) : Number(raw);
    const valid = Number.isFinite(n) ? n : (fin ? 0 : NaN);
    if (fin) setText(String(valid));
    if (Number.isFinite(valid) && valid !== Number(value ?? 0)) onChange(valid);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={() => setFocused(true)}
      onChange={e => { setText(e.target.value); commit(e.target.value, false); }}
      onBlur={e => { setFocused(false); commit(e.target.value.trim(), true); }}
      className={`${B_INP} ${className}`}
    />
  );
};

function BasicFallbackUI(props) {
  const {
    isRunning, onUpload, onStop, onReset, onImportProject, onImportWorkspaceConfig,
    onExportProject, onRestoreDefaults, tabs, currentTab, onSelectTab, onAddTab,
    onCloseTab, onRenameTab, onEditorChange, runtimeLogs, onClearLogs, runtimeLogRef,
    uartConsoleRef, sceneRef, environmentMap, onImportMap, onClearMap, hardwareConfig,
    updateBaseLink, updatePeripheral, removePeripheral, addPeripheral, sceneEntities,
    addSceneEntity, removeSceneEntity, updateSceneEntity, getEntityPose, poseInputs,
    setPoseInputs, onApplyPoseOverride, uiRefs
  } = props;

  const [activeTab, setActiveTab] = useState('hardware');
  const [newPartType, setNewPartType] = useState('dc_motor');
  const [renamingId, setRenamingId] = useState(null);
  const [renameVal, setRenameVal] = useState('');
  const [split, setSplit] = useState({ left: 50, editor: 65, canvas: 62 });

  const startResize = (e, key, vertical) => {
    e.preventDefault();
    const rect = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const onMove = (ev) => {
      const pct = vertical ? ((ev.clientX - rect.left) / rect.width) * 100 : ((ev.clientY - rect.top) / rect.height) * 100;
      setSplit(s => ({ ...s, [key]: Math.max(15, Math.min(85, pct)) }));
    };
    const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const pinSel = (p, lbl, key, { analog, allowOn, val = p[key] } = {}) => (
    <label key={key}>{lbl}{' '}
      <select value={val} onChange={e => updatePeripheral(p.id, key, e.target.value)} className={B_INP}>
        {allowOn && <option value={-1}>Always On</option>}
        {analog && val < 14 && <option value={val}>{pinLabel(val)}</option>}
        {analog ? B_PIN_OPTS.slice(14) : B_PIN_OPTS}
      </select>
    </label>
  );

  const commitArena = (el, ent, key) => {
    const raw = el.value.trim();
    const n = raw === '' ? NaN : Number(raw);
    if (Number.isFinite(n)) {
      updateSceneEntity(ent.id, key, n);
      el.value = key === 'angle' ? (((n % 360) + 360) % 360).toFixed(2) : String(Math.round(n));
    } else {
      const p = getEntityPose(ent);
      el.value = key === 'angle' ? p.angleDeg.toFixed(2) : String(Math.round(p[key]));
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-[11px] font-sans overflow-hidden">
      <header className="h-8 border-b border-stone-300 dark:border-stone-800 flex items-center px-2 gap-1.5 shrink-0">
        <button onClick={onUpload} disabled={isRunning} className={B_BTN}>▶ Upload</button>
        <button onClick={onStop} className={B_BTN}>■ Stop</button>
        <button onClick={onReset} className={B_BTN}>↺ Reset</button>
        <span className="text-stone-500 ml-1">{isRunning ? '● Running' : '○ Idle'}</span>
        <div className="flex-1" />
        <label className={`cursor-pointer ${B_BTN}`}>
          Import
          <input type="file" accept=".json,.zip" className="hidden" onChange={e => {
            const f = e.target.files?.[0];
            if (f) f.name.toLowerCase().endsWith('.zip') ? onImportProject(e) : onImportWorkspaceConfig(e);
          }} />
        </label>
        <button onClick={onExportProject} className={B_BTN}>Export</button>
        <button onClick={onRestoreDefaults} className={`${B_BTN} text-rose-500`}>Defaults</button>
      </header>

      <main className="flex-1 flex overflow-hidden">
        <div style={{ width: `${split.left}%` }} className="flex flex-col overflow-hidden">
          <div style={{ height: `${split.editor}%` }} className="flex flex-col overflow-hidden">
            <div className="flex items-center border-b border-stone-300 dark:border-stone-800 bg-stone-100 dark:bg-stone-900 overflow-x-auto shrink-0">
              {tabs.map(t => (
                <div
                  key={t.id}
                  onClick={() => onSelectTab(t.id)}
                  onDoubleClick={() => { setRenamingId(t.id); setRenameVal(t.name); }}
                  title="Double-click to rename"
                  className={`flex items-center gap-1 px-2 py-1 cursor-pointer border-r border-stone-300 dark:border-stone-800 shrink-0 ${t.id === currentTab.id ? 'bg-stone-50 dark:bg-stone-950 font-bold' : 'opacity-65'}`}
                >
                  {renamingId === t.id ? (
                    <input
                      autoFocus
                      value={renameVal}
                      onClick={e => e.stopPropagation()}
                      onChange={e => setRenameVal(e.target.value)}
                      onBlur={() => { onRenameTab(t.id, renameVal); setRenamingId(null); }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') { onRenameTab(t.id, renameVal); setRenamingId(null); }
                        else if (e.key === 'Escape') setRenamingId(null);
                      }}
                      className={`${B_INP} w-24 text-left`}
                    />
                  ) : <span>{t.name}</span>}
                  {tabs.length > 1 && <button onClick={e => { e.stopPropagation(); onCloseTab(t.id); }} className="hover:text-rose-500">×</button>}
                </div>
              ))}
              <button onClick={onAddTab} className="px-2 py-1 font-bold">+</button>
            </div>
            <div className="flex-1 min-h-0">
              <Editor height="100%" defaultLanguage="cpp" path={currentTab.id} theme="vs-dark" value={currentTab.content} onChange={onEditorChange} options={{ minimap: { enabled: false }, fontSize: 12 }} />
            </div>
          </div>

          <div onMouseDown={e => startResize(e, 'editor', false)} className="h-1 bg-stone-300 dark:bg-stone-800 cursor-row-resize shrink-0" />

          <div className="flex-1 flex overflow-hidden font-mono">
            <div className="w-1/2 flex flex-col border-r border-stone-300 dark:border-stone-800">
              <div className="px-2 py-0.5 border-b border-stone-300 dark:border-stone-800 font-sans font-bold flex justify-between">
                <span>Output</span><button onClick={onClearLogs} className="font-normal opacity-70">Clear</button>
              </div>
              <div ref={runtimeLogRef} className="flex-1 p-1.5 overflow-y-auto">{runtimeLogs.map((l, i) => <div key={i}>{l}</div>)}</div>
            </div>
            <div className="w-1/2 flex flex-col">
              <div className="px-2 py-0.5 border-b border-stone-300 dark:border-stone-800 font-sans font-bold flex justify-between">
                <span>Serial 115200</span><button onClick={() => { if (uartConsoleRef.current) uartConsoleRef.current.textContent = ''; }} className="font-normal opacity-70">Clear</button>
              </div>
              <div ref={uartConsoleRef} className="flex-1 p-1.5 overflow-y-auto whitespace-pre-wrap" />
            </div>
          </div>
        </div>

        <div onMouseDown={e => startResize(e, 'left', true)} className="w-1 bg-stone-300 dark:bg-stone-800 cursor-col-resize shrink-0" />

        <div className="flex-1 flex flex-col overflow-hidden">
          <div style={{ height: `${split.canvas}%` }} className="flex flex-col overflow-hidden">
            <div className="px-2 py-1 border-b border-stone-300 dark:border-stone-800 flex justify-between items-center shrink-0">
              <span className="font-bold">Viewport</span>
              <div className="flex gap-2">
                {environmentMap && <button onClick={onClearMap} className="text-rose-500">Clear Map</button>}
                <label className="cursor-pointer underline">Import Map<input type="file" accept="image/*" className="hidden" onChange={onImportMap} /></label>
              </div>
            </div>
            <div
              ref={sceneRef}
              className="flex-1 relative overflow-hidden min-h-0 bg-stone-100"
              style={{
                backgroundImage: environmentMap ? `url(${environmentMap})` : 'radial-gradient(circle, #cbd5e1 1px, transparent 1px)',
                backgroundSize: environmentMap ? 'auto' : '24px 24px',
                backgroundPosition: 'center',
                backgroundRepeat: environmentMap ? 'no-repeat' : 'repeat'
              }}
            />
          </div>

          <div onMouseDown={e => startResize(e, 'canvas', false)} className="h-1 bg-stone-300 dark:bg-stone-800 cursor-row-resize shrink-0" />

          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="flex border-b border-stone-300 dark:border-stone-800 shrink-0">
              {['hardware', 'environment', 'odometry'].map(t => (
                <button key={t} onClick={() => setActiveTab(t)} className={`px-2.5 py-1 capitalize ${activeTab === t ? 'bg-stone-200 dark:bg-stone-800 font-bold' : 'opacity-65'}`}>{t}</button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-2">
              {activeTab === 'hardware' && (
                <>
                  <div className="flex justify-between items-center">
                    <span className="font-bold">Chassis</span>
                    <div className="flex items-center gap-1.5">
                      <input type="color" value={hardwareConfig.baseLinkColor} onChange={e => updateBaseLink('baseLinkColor', e.target.value)} className="w-5 h-5" />
                      <label>W <BasicNumInput value={hardwareConfig.baseLinkW} onChange={v => updateBaseLink('baseLinkW', v)} /></label>
                      <label>H <BasicNumInput value={hardwareConfig.baseLinkH} onChange={v => updateBaseLink('baseLinkH', v)} /></label>
                    </div>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="font-bold">Peripherals</span>
                    <div className="flex gap-1.5">
                      <select value={newPartType} onChange={e => setNewPartType(e.target.value)} className={B_INP}>
                        {Object.entries(PART_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                      <button onClick={() => addPeripheral(newPartType)} className={B_BTN}>+ Add</button>
                    </div>
                  </div>
                  {hardwareConfig.peripherals.map(p => (
                    <div key={p.id} className="p-1.5 border border-stone-300 dark:border-stone-800 rounded space-y-1">
                      <div className="flex items-center gap-1.5">
                        {p.type !== 'rgb_sensor' && <span ref={el => { if (el) uiRefs.current.pins[p.id] = el; else delete uiRefs.current.pins[p.id]; }} className="text-zinc-500">●</span>}
                        <span className="font-bold uppercase">{PART_LABELS[p.type]}</span>
                        <input value={p.name} onChange={e => updatePeripheral(p.id, 'name', e.target.value)} className={`${B_INP} flex-1 text-left`} />
                        <input type="color" value={p.color} onChange={e => updatePeripheral(p.id, 'color', e.target.value)} className="w-4 h-4" />
                        <button onClick={() => removePeripheral(p.id)} className="text-rose-500 px-1">×</button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {p.type === 'dc_motor' && [pinSel(p, 'PWM', 'pin'), pinSel(p, 'DIR', 'directionPin')]}
                        {p.type === 'ir_led_sensor' && [
                          <label key="m">Target <select value={getMeasureMode(p)} onChange={e => updatePeripheral(p.id, 'measureMode', e.target.value)} className={B_INP}><option value="surface">Surface</option><option value="object">Object</option></select></label>,
                          pinSel(p, 'LED', 'ledPin', { allowOn: true, val: p.ledPin ?? (p.pin < 14 ? p.pin : -1) }),
                          pinSel(p, 'Pin', 'pin')
                        ]}
                        {p.type === 'grabber' && pinSel(p, 'Pin', 'pin')}
                        {p.type === 'ultrasonic_sensor' && <>{pinSel(p, 'Trig', 'triggerPin')}{pinSel(p, 'Echo', 'echoPin')}<label>Range <BasicNumInput value={p.range ?? 400} onChange={v => updatePeripheral(p.id, 'range', v)} /></label></>}
                        {p.type === 'rgb_sensor' && [
                          <label key="m">Target <select value={getMeasureMode(p)} onChange={e => updatePeripheral(p.id, 'measureMode', e.target.value)} className={B_INP}><option value="surface">Surface</option><option value="object">Object</option></select></label>,
                          ...[['R', 'pinR'], ['G', 'pinG'], ['B', 'pinB']].map(([l, k]) => pinSel(p, l, k, { analog: true }))
                        ]}
                        {[['X', 'offsetX'], ['Y', 'offsetY'], ['°', 'angle']].map(([l, k]) => (
                          <label key={k}>{l} <BasicNumInput value={p[k]} onChange={v => updatePeripheral(p.id, k, v)} /></label>
                        ))}
                      </div>
                    </div>
                  ))}
                </>
              )}

              {activeTab === 'environment' && (
                <>
                  <div className="flex justify-end"><button onClick={addSceneEntity} className={B_BTN}>+ Add Rigid Body</button></div>
                  {sceneEntities.map(e => {
                    const pose = getEntityPose(e);
                    return (
                      <div key={e.id} className="p-1.5 border border-stone-300 dark:border-stone-800 rounded space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[10px]">{e.isStatic ? 'STATIC' : 'DYNAMIC'}</span>
                          <input value={e.name} onChange={ev => updateSceneEntity(e.id, 'name', ev.target.value)} className={`${B_INP} flex-1 text-left`} />
                          <input type="color" value={e.color} onChange={ev => updateSceneEntity(e.id, 'color', ev.target.value)} className="w-4 h-4" />
                          <button onClick={() => removeSceneEntity(e.id)} className="text-rose-500 px-1">×</button>
                        </div>
                        <div className="flex flex-wrap gap-2 items-center">
                          <label>W <BasicNumInput value={e.w} onChange={v => updateSceneEntity(e.id, 'w', v)} className="w-9" /></label>
                          <label>H <BasicNumInput value={e.h} onChange={v => updateSceneEntity(e.id, 'h', v)} className="w-9" /></label>
                          <label><input type="checkbox" checked={e.isStatic} onChange={ev => updateSceneEntity(e.id, 'isStatic', ev.target.checked)} /> Static</label>
                          <label><input type="checkbox" disabled={e.isStatic} checked={!e.isStatic && e.isGraspable} onChange={ev => updateSceneEntity(e.id, 'isGraspable', ev.target.checked)} /> Grasp</label>
                          {[['X', 'x', 'x', Math.round(pose.x)], ['Y', 'y', 'y', Math.round(pose.y)], ['°', 'ang', 'angle', pose.angleDeg.toFixed(2)]].map(([lbl, pfx, k, v]) => (
                            <label key={k}>{lbl} <input
                              ref={el => { if (el) uiRefs.current.arena[`${pfx}-${e.id}`] = el; else delete uiRefs.current.arena[`${pfx}-${e.id}`]; }}
                              defaultValue={v}
                              onBlur={ev => commitArena(ev.target, e, k)}
                              onKeyDown={ev => { if (ev.key === 'Enter') ev.currentTarget.blur(); }}
                              className={`${B_INP} w-10`}
                            /></label>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {activeTab === 'odometry' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5 font-mono">
                    {[['PORTB', 'portb', '00000000', ''], ['X', 'x', '0', ''], ['Y', 'y', '0', ''], ['YAW', 'yaw', '0.00', '°']].map(([l, k, init, sfx]) => (
                      <div key={k}>{l}: <span ref={el => { if (el) uiRefs.current.hud[k] = el; else delete uiRefs.current.hud[k]; }}>{init}</span>{sfx}</div>
                    ))}
                  </div>
                  <div className="flex gap-2 items-center pt-1 border-t border-stone-300 dark:border-stone-800">
                    {[['X', 'x'], ['Y', 'y'], ['°', 'yaw']].map(([l, k]) => (
                      <label key={k}>{l} <input value={poseInputs[k]} onChange={e => setPoseInputs(p => ({ ...p, [k]: e.target.value }))} onKeyDown={e => e.key === 'Enter' && onApplyPoseOverride()} className={`${B_INP} w-12`} /></label>
                    ))}
                    <button onClick={onApplyPoseOverride} className={B_BTN}>Set Pose</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

// ==========================================
// 3. UTILITIES & AVR8JS HELPERS
// ==========================================

const safeStorageGet = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const safeStorageSet = (key, value) => { try { localStorage.setItem(key, value); return true; } catch { return false; } };
const safeStorageRemove = (key) => { try { localStorage.removeItem(key); return true; } catch { return false; } };

const getUltrasonicMaxRange = (range) => {
  if (range === undefined || range === null || range === '') return 400;
  const num = Number(range);
  return Number.isFinite(num) ? Math.max(0, num) : 400;
};

const releaseEndEffectorState = (engine, state) => {
  if (!state) return;
  if (engine && state.constraints) {
    const constraints = Array.isArray(state.constraints) ? state.constraints : [state.constraints];
    constraints.forEach((c) => Matter.World.remove(engine.world, c));
  }
  if (state.target) {
    if (state.originalFilter) {
      state.target.collisionFilter.group = state.originalFilter.group;
      state.target.collisionFilter.category = state.originalFilter.category;
      state.target.collisionFilter.mask = state.originalFilter.mask;
    } else {
      state.target.collisionFilter.group = state.originalGroup ?? 0;
    }
  }
  state.constraints = null;
  state.target = null;
  state.originalFilter = null;
  state.isHigh = false;
};

const getWorkspaceConfig = () => {
  try {
    const saved = safeStorageGet('workspace-config');
    if (saved) {
      const parsed = JSON.parse(saved);
      const hwConfig = parsed.hardwareConfig || {};
      if (!hwConfig.peripherals) {
        hwConfig.peripherals = DEFAULT_WORKSPACE_CONFIG.hardwareConfig.peripherals.map(p => ({ ...p, id: generateId() }));
      }
      return { ...DEFAULT_WORKSPACE_CONFIG, ...parsed, hardwareConfig: { ...DEFAULT_WORKSPACE_CONFIG.hardwareConfig, ...hwConfig } };
    }
  } catch {}
  return {
    ...DEFAULT_WORKSPACE_CONFIG,
    hardwareConfig: {
      ...DEFAULT_WORKSPACE_CONFIG.hardwareConfig,
      peripherals: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.peripherals.map(p => ({ ...p, id: generateId() }))
    }
  };
};

const formatPoseInputs = (x, y, yawRad) => {
  const safeX = Number.isFinite(Number(x)) ? Number(x) : DEFAULT_WORKSPACE_CONFIG.originX;
  const safeY = Number.isFinite(Number(y)) ? Number(y) : DEFAULT_WORKSPACE_CONFIG.originY;
  const safeYaw = Number.isFinite(Number(yawRad)) ? Number(yawRad) : DEFAULT_WORKSPACE_CONFIG.originYaw;
  const deg = (((safeYaw * (180 / Math.PI)) % 360) + 360) % 360;
  return { x: String(Math.round(safeX)), y: String(Math.round(safeY)), yaw: deg.toFixed(2) };
};

let colorParseCtx = null;

const parseSerializedColor = (str) => {
  const hexMatch = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(str);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) };
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(str);
  if (rgbMatch) {
    const clampByte = (n) => Math.max(0, Math.min(255, Math.round(Number(n))));
    const r = clampByte(rgbMatch[1]), g = clampByte(rgbMatch[2]), b = clampByte(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return { r, g, b };
  }
  return null;
};

const parseColorToRGB = (colorStr) => {
  if (!colorStr || typeof colorStr !== 'string') return null;
  const trimmed = colorStr.trim();
  const direct = parseSerializedColor(trimmed);
  if (direct) return direct;
  if (typeof document !== 'undefined') {
    if (!colorParseCtx) {
      const c = document.createElement('canvas');
      c.width = 1; c.height = 1;
      colorParseCtx = c.getContext('2d');
    }
    if (colorParseCtx) {
      colorParseCtx.fillStyle = '#010203';
      colorParseCtx.fillStyle = trimmed;
      const normalized = colorParseCtx.fillStyle;
      if (normalized !== '#010203') return parseSerializedColor(normalized);
    }
  }
  return null;
};

const getOppositeColor = (color) => {
  const rgb = parseColorToRGB(color);
  if (!rgb) return '#000000';
  const r = 255 - rgb.r, g = 255 - rgb.g, b = 255 - rgb.b;
  if (Math.abs(r - 128) < 30 && Math.abs(g - 128) < 30 && Math.abs(b - 128) < 30) return r > 128 ? '#000000' : '#ffffff';
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
};

const loadHex = (source, target) => {
  if (typeof source !== 'string') throw new TypeError('HEX source must be a string.');
  if (!(target instanceof Uint8Array)) throw new TypeError('Flash target must be a Uint8Array.');
  const image = new Uint8Array(target.length);
  image.fill(0xff);
  const written = new Uint8Array(target.length);
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  let baseAddress = 0, eof = false, dataBytes = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) continue;
    const fail = (msg) => { throw new Error(`HEX line ${index + 1}: ${msg}`); };
    if (eof) fail('Unexpected content after EOF.');
    if (!line.startsWith(':') || !/^[0-9a-fA-F]+$/.test(line.slice(1)) || (line.length - 1) % 2 !== 0) fail('Invalid record syntax.');

    const record = new Uint8Array((line.length - 1) / 2);
    for (let i = 0; i < record.length; i++) record[i] = Number.parseInt(line.slice(1 + i * 2, 3 + i * 2), 16);
    if (record.length < 5) fail('Record is too short.');
    const count = record[0], address = record[1] * 256 + record[2], type = record[3];
    if (record.length !== count + 5) fail('Declared byte count does not match record length.');

    let checksum = 0;
    for (const byte of record) checksum = (checksum + byte) & 0xff;
    if (checksum !== 0) fail('Checksum mismatch.');

    const data = record.subarray(4, 4 + count);
    const requireShape = (len) => { if (count !== len || address !== 0) fail(`Invalid type ${type.toString(16).padStart(2, '0')} record.`); };

    switch (type) {
      case 0x00: {
        if (address + count > 0x10000) fail('Data record crosses a 64 KiB address boundary.');
        const start = baseAddress + address, end = start + count;
        if (start > target.length || end > target.length) fail(`Data exceeds flash capacity (${target.length} bytes).`);
        for (let i = 0; i < count; i++) {
          const dest = start + i;
          if (written[dest] && image[dest] !== data[i]) fail(`Conflicting data at address 0x${dest.toString(16)}.`);
          if (!written[dest]) dataBytes++;
          image[dest] = data[i];
          written[dest] = 1;
        }
        break;
      }
      case 0x01: requireShape(0); eof = true; break;
      case 0x02: requireShape(2); baseAddress = (data[0] * 256 + data[1]) * 16; break;
      case 0x04: requireShape(2); baseAddress = (data[0] * 256 + data[1]) * 65536; break;
      case 0x03:
      case 0x05: requireShape(4); break;
      default: fail(`Unsupported record type 0x${type.toString(16)}.`);
    }
  }
  if (!eof) throw new Error('HEX file is missing its EOF record.');
  if (dataBytes === 0) throw new Error('HEX file contains no program data.');
  target.set(image);
};

const gpioByCPU = new WeakMap();

const resolveArduinoPin = (cpu, pin) => {
  const io = gpioByCPU.get(cpu);
  if (!io || !Number.isInteger(pin)) return null;
  if (pin >= 0 && pin <= 7) return { port: io.portD, bit: pin, inputAddress: 0x29, ddrAddress: 0x2a };
  if (pin >= 8 && pin <= 13) return { port: io.portB, bit: pin - 8, inputAddress: 0x23, ddrAddress: 0x24 };
  if (pin >= 14 && pin <= 19) return { port: io.portC, bit: pin - 14, inputAddress: 0x26, ddrAddress: 0x27 };
  return null;
};

const initializeGPIO = (cpu) => {
  const io = {
    portB: new AVRIOPort(cpu, portBConfig),
    portC: new AVRIOPort(cpu, portCConfig),
    portD: new AVRIOPort(cpu, portDConfig),
    meters: new Map(),
  };
  gpioByCPU.set(cpu, io);
  for (let pin = 0; pin <= 19; pin++) {
    const { port, bit } = resolveArduinoPin(cpu, pin);
    const high = port.pinState(bit) === PinState.High;
    io.meters.set(pin, {
      high, lastEdgeCycle: cpu.cycles,
      lastRiseCycle: high ? cpu.cycles : null,
      lastFallCycle: high ? null : cpu.cycles,
      lastPeriod: 0, lastHighCycles: 0, hasNewPeriod: false,
      value: high ? 255 : 0,
    });
  }
  const watchPort = (port, firstPin, count) => {
    port.addListener(() => {
      const now = cpu.cycles;
      for (let bit = 0; bit < count; bit++) {
        const meter = io.meters.get(firstPin + bit);
        const nextHigh = port.pinState(bit) === PinState.High;
        if (nextHigh === meter.high) continue;
        if (nextHigh) {
          if (meter.lastRiseCycle !== null && meter.lastFallCycle !== null && meter.lastFallCycle >= meter.lastRiseCycle) {
            const period = now - meter.lastRiseCycle;
            const highCycles = meter.lastFallCycle - meter.lastRiseCycle;
            if (period > 0 && period <= PWM_IDLE_TIMEOUT_CYCLES) {
              meter.lastPeriod = period;
              meter.lastHighCycles = highCycles;
              meter.hasNewPeriod = true;
            }
          }
          meter.lastRiseCycle = now;
        } else {
          meter.lastFallCycle = now;
        }
        meter.high = nextHigh;
        meter.lastEdgeCycle = now;
      }
    });
  };
  watchPort(io.portD, 0, 8);
  watchPort(io.portB, 8, 6);
  watchPort(io.portC, 14, 6);
  return io;
};

const capturePWMDuties = (cpu) => {
  const io = gpioByCPU.get(cpu);
  if (!io) return;
  const now = cpu.cycles;
  for (const meter of io.meters.values()) {
    if (meter.hasNewPeriod) {
      meter.value = Math.max(0, Math.min(255, Math.round((meter.lastHighCycles / meter.lastPeriod) * 255)));
      meter.hasNewPeriod = false;
    } else if (now - meter.lastEdgeCycle >= PWM_IDLE_TIMEOUT_CYCLES) {
      meter.value = meter.high ? 255 : 0;
      meter.lastPeriod = 0;
      meter.lastHighCycles = 0;
    }
  }
};

const getPinState = (cpu, pin) => {
  const resolved = resolveArduinoPin(cpu, pin);
  return resolved ? (cpu.readData(resolved.inputAddress) & (1 << resolved.bit)) !== 0 : false;
};

const isPinInput = (cpu, pin) => {
  const resolved = resolveArduinoPin(cpu, pin);
  return resolved ? (cpu.data[resolved.ddrAddress] & (1 << resolved.bit)) === 0 : false;
};

const getPinPWM = (cpu, pin) => gpioByCPU.get(cpu)?.meters.get(pin)?.value ?? 0;

const setExternalPin = (cpu, pin, isHigh, externalPinStates) => {
  const resolved = resolveArduinoPin(cpu, pin);
  if (!resolved) return;
  const high = Boolean(isHigh);
  if (externalPinStates) externalPinStates[pin] = high;
  resolved.port.setPin(resolved.bit, high);
};

const setCPUWriteHook = (cpu, addr, callback) => {
  if (typeof cpu.onWrite === 'function') cpu.onWrite(addr, callback);
  else cpu.writeHooks[addr] = callback;
};

const getOpticalControlPin = (part) => (part.ledPin !== undefined ? part.ledPin : (part.pin < 14 ? part.pin : -1));

const getOpticalLedIntensity = (cpu, part) => {
  const controlPin = getOpticalControlPin(part);
  if (controlPin === -1) return 1;
  const meter = gpioByCPU.get(cpu)?.meters.get(controlPin);
  const isDigitalHigh = getPinState(cpu, controlPin);
  if (meter && meter.lastPeriod > 0 && (cpu.cycles - meter.lastEdgeCycle) < PWM_IDLE_TIMEOUT_CYCLES) return meter.value / 255.0;
  if (meter && meter.lastPeriod === 0 && (cpu.cycles - meter.lastEdgeCycle) < PWM_IDLE_TIMEOUT_CYCLES) return isDigitalHigh ? 1 : 0;
  const pwmVal = getPinPWM(cpu, controlPin);
  return pwmVal > 0 ? (pwmVal / 255.0) : (isDigitalHigh ? 1 : 0);
};

// ==========================================
// 4. CANVAS DRAWING & SIMULATION HELPERS
// ==========================================

const renderOpticalBeam = (ctx, p, state, robot, oppColor, hexColor, engine, validBodies, vOffX, vOffY) => {
  const intensity = state ? state.intensity : 0;
  const mode = getMeasureMode(p);
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);

  if (mode === 'surface') {
    if (intensity > 0) {
      ctx.beginPath();
      const spotGrad = ctx.createRadialGradient(p.offsetX, p.offsetY, 1, p.offsetX, p.offsetY, 12);
      spotGrad.addColorStop(0, `rgba(255, 255, 255, ${0.85 * intensity})`);
      spotGrad.addColorStop(0.45, `rgba(216, 180, 254, ${0.55 * intensity})`);
      spotGrad.addColorStop(1, 'rgba(168, 85, 247, 0)');
      ctx.fillStyle = spotGrad;
      ctx.arc(p.offsetX, p.offsetY, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(p.offsetX, p.offsetY);
    ctx.rotate(pAngleRad);
    ctx.beginPath(); ctx.arc(0, 0, 3.2, 0, Math.PI * 2); ctx.fillStyle = oppColor; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, 2, 0, Math.PI * 2); ctx.fillStyle = intensity > 0 ? '#f5d0fe' : hexColor; ctx.fill();
    ctx.restore();
    return;
  }

  const spreadDeg = 45, maxRange = 80;
  if (intensity > 0) {
    const halfSpreadRad = (spreadDeg / 2) * (Math.PI / 180);
    const numRays = 9;
    const beamPoints = [];
    const cosR = Math.cos(robot.angle), sinR = Math.sin(robot.angle);
    const localX = p.offsetX - vOffX, localY = p.offsetY - vOffY;

    for (let i = 0; i < numRays; i++) {
      const rayRelAngle = pAngleRad - halfSpreadRad + (spreadDeg * (Math.PI / 180) * (i / (numRays - 1)));
      const rayGlobalAngle = robot.angle + rayRelAngle;
      const tipGlobalX = robot.position.x + (localX * cosR) - (localY * sinR);
      const tipGlobalY = robot.position.y + (localX * sinR) + (localY * cosR);
      let hitDist = maxRange;
      if (engine && validBodies) {
        for (let d = 0; d <= maxRange; d += 2) {
          if (Matter.Query.point(validBodies, { x: tipGlobalX + Math.cos(rayGlobalAngle) * d, y: tipGlobalY + Math.sin(rayGlobalAngle) * d }).length > 0) {
            hitDist = d;
            break;
          }
        }
      }
      beamPoints.push({ x: p.offsetX + Math.cos(rayRelAngle) * hitDist, y: p.offsetY + Math.sin(rayRelAngle) * hitDist });
    }

    ctx.beginPath();
    ctx.moveTo(p.offsetX, p.offsetY);
    beamPoints.forEach(pt => ctx.lineTo(pt.x, pt.y));
    ctx.closePath();
    const grad = ctx.createRadialGradient(p.offsetX, p.offsetY, 2, p.offsetX, p.offsetY, maxRange);
    grad.addColorStop(0, `rgba(192, 132, 252, ${0.45 * intensity})`);
    grad.addColorStop(0.5, `rgba(167, 139, 250, ${0.2 * intensity})`);
    grad.addColorStop(1, 'rgba(139, 92, 246, 0)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    const haloGrad = ctx.createRadialGradient(p.offsetX, p.offsetY, 1, p.offsetX, p.offsetY, 8);
    haloGrad.addColorStop(0, `rgba(255, 255, 255, ${0.9 * intensity})`);
    haloGrad.addColorStop(0.4, `rgba(232, 191, 255, ${0.7 * intensity})`);
    haloGrad.addColorStop(1, 'rgba(192, 132, 252, 0)');
    ctx.fillStyle = haloGrad;
    ctx.arc(p.offsetX, p.offsetY, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(p.offsetX, p.offsetY);
  ctx.rotate(pAngleRad);
  ctx.fillStyle = oppColor;
  ctx.fillRect(-3, -2.5, 2, 5);
  ctx.beginPath();
  ctx.arc(0, 0, 2.8, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(-1, 2.8); ctx.lineTo(-1, -2.8); ctx.closePath();
  ctx.fillStyle = intensity > 0 ? '#f5d0fe' : hexColor;
  ctx.fill();
  ctx.restore();
};

const renderEndEffector = (ctx, p, state) => {
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);
  ctx.save();
  ctx.translate(p.offsetX, p.offsetY);
  ctx.rotate(pAngleRad);
  ctx.beginPath();
  ctx.moveTo(-3, -5); ctx.lineTo(4, -5); ctx.lineTo(6, -3);
  ctx.lineTo(6, 3); ctx.lineTo(4, 5); ctx.lineTo(-3, 5);
  ctx.closePath();
  ctx.fill();
  if (state && state.constraints) {
    ctx.beginPath(); ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 2;
    ctx.moveTo(0, 0); ctx.lineTo(20, 0); ctx.stroke();
  }
  ctx.restore();
};

const renderUltrasonicSensor = (ctx, p, state, hexColor) => {
  const maxRange = getUltrasonicMaxRange(p.range);
  const hitDist = state ? Math.min(maxRange, state.lastDist) : maxRange;
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);
  ctx.beginPath(); ctx.arc(p.offsetX, p.offsetY, 2, 0, 2 * Math.PI); ctx.fill();
  ctx.beginPath(); ctx.strokeStyle = hexColor; ctx.globalAlpha = 0.3;
  ctx.moveTo(p.offsetX, p.offsetY);
  ctx.lineTo(p.offsetX + Math.cos(pAngleRad) * hitDist, p.offsetY + Math.sin(pAngleRad) * hitDist);
  ctx.stroke();
  ctx.globalAlpha = 1.0;
};

const renderRGBSensor = (ctx, p, hexColor, oppColor, robot, engine, validBodies, vOffX, vOffY) => {
  const mode = getMeasureMode(p);
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);

  if (mode === 'object') {
    let hitDist = OBJECT_SENSOR_RANGE;
    if (engine && validBodies && robot) {
      const cosR = Math.cos(robot.angle), sinR = Math.sin(robot.angle);
      const localX = p.offsetX - vOffX, localY = p.offsetY - vOffY;
      const tipGlobalX = robot.position.x + (localX * cosR) - (localY * sinR);
      const tipGlobalY = robot.position.y + (localX * sinR) + (localY * cosR);
      const rayGlobalAngle = robot.angle + pAngleRad;
      for (let d = 0; d <= OBJECT_SENSOR_RANGE; d += 2) {
        if (Matter.Query.point(validBodies, { x: tipGlobalX + Math.cos(rayGlobalAngle) * d, y: tipGlobalY + Math.sin(rayGlobalAngle) * d }).length > 0) {
          hitDist = d;
          break;
        }
      }
    }
    ctx.save();
    ctx.beginPath(); ctx.strokeStyle = hexColor || '#fbbf24'; ctx.globalAlpha = 0.45; ctx.setLineDash([2, 2]);
    ctx.moveTo(p.offsetX, p.offsetY);
    ctx.lineTo(p.offsetX + Math.cos(pAngleRad) * hitDist, p.offsetY + Math.sin(pAngleRad) * hitDist);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(p.offsetX, p.offsetY);
  ctx.rotate(pAngleRad);
  ctx.fillStyle = hexColor || '#1e293b';
  ctx.fillRect(-4, -5, 8, 10);
  if (mode === 'surface') { ctx.strokeStyle = oppColor; ctx.lineWidth = 0.8; ctx.strokeRect(-4, -5, 8, 10); }
  ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(-1.5, -2.5, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(1.5, -2.5, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(0, 1.5, 1.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
};

const renderGenericPeripheral = (ctx, p) => {
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);
  ctx.beginPath(); ctx.arc(p.offsetX, p.offsetY, 2, 0, 2 * Math.PI); ctx.fill();
  ctx.beginPath(); ctx.moveTo(p.offsetX, p.offsetY); ctx.lineTo(p.offsetX + Math.cos(pAngleRad) * 5, p.offsetY + Math.sin(pAngleRad) * 5); ctx.stroke();
};

const renderRobotAssembly = (ctx, robot, buildConfig, states, engine, validBodies) => {
  ctx.save();
  ctx.translate(robot.position.x, robot.position.y);
  ctx.rotate(robot.angle);
  const vOffX = robot.plugin?.visualOffsetX || 0, vOffY = robot.plugin?.visualOffsetY || 0;
  ctx.translate(-vOffX, -vOffY);

  const w2 = Math.max(10, buildConfig.baseLinkW) / 2, h2 = Math.max(10, buildConfig.baseLinkH) / 2;
  const oppChassisColor = getOppositeColor(buildConfig.baseLinkColor || DEFAULT_COLORS.base_link);

  ctx.strokeStyle = oppChassisColor; ctx.globalAlpha = 0.15; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -w2; x <= w2; x += 10) { ctx.moveTo(x, -h2); ctx.lineTo(x, h2); }
  for (let y = -h2; y <= h2; y += 10) { ctx.moveTo(-w2, y); ctx.lineTo(w2, y); }
  ctx.stroke();

  ctx.globalAlpha = 0.7; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(15, 0); ctx.lineTo(10, -5); ctx.moveTo(15, 0); ctx.lineTo(10, 5); ctx.stroke();
  ctx.globalAlpha = 1.0;

  buildConfig.peripherals.forEach(p => {
    const hexColor = p.color || DEFAULT_COLORS[p.type] || '#ffffff';
    const oppColor = getOppositeColor(hexColor);
    ctx.fillStyle = oppColor; ctx.strokeStyle = oppColor; ctx.lineWidth = 1.5;
    if (p.type === 'grabber') renderEndEffector(ctx, p, states.endEffector[p.id]);
    else if (p.type === 'ir_led_sensor') renderOpticalBeam(ctx, p, states.optical[p.id], robot, oppColor, hexColor, engine, validBodies, vOffX, vOffY);
    else if (p.type === 'ultrasonic_sensor') renderUltrasonicSensor(ctx, p, states.ultrasonic[p.id], hexColor);
    else if (p.type === 'rgb_sensor') renderRGBSensor(ctx, p, hexColor, oppColor, robot, engine, validBodies, vOffX, vOffY);
    else renderGenericPeripheral(ctx, p);
  });
  ctx.restore();
};

const processActuator = (cpu, part, pinUis, robot) => {
  let power = getPinPWM(cpu, part.pin) / 255.0;
  if (part.directionPin !== undefined && getPinState(cpu, part.directionPin)) power = -power;
  const isRunning = Math.abs(power) > 0;
  const uiEl = pinUis[part.id];
  if (uiEl) {
    if (power > 0) uiEl.className = 'transition-colors duration-75 text-emerald-400 drop-shadow-[0_0_5px_rgba(52,211,153,0.8)]';
    else if (power < 0) uiEl.className = 'transition-colors duration-75 text-rose-400 drop-shadow-[0_0_5px_rgba(251,113,133,0.8)]';
    else uiEl.className = 'transition-colors duration-75 text-zinc-500';
    uiEl.style.opacity = isRunning ? (0.4 + (Math.abs(power) * 0.6)) : 1;
  }
  if (isRunning) {
    const pAngleRad = (part.angle || 0) * (Math.PI / 180);
    const forceX = Math.cos(pAngleRad) * power, forceY = Math.sin(pAngleRad) * power;
    const localX = part.offsetX - (robot.plugin?.visualOffsetX || 0);
    const localY = part.offsetY - (robot.plugin?.visualOffsetY || 0);
    return [forceX, forceY, ((localX * forceY) - (localY * forceX)) * 0.0032];
  }
  return [0, 0, 0];
};

const processOpticalSensor = (cpu, part, opticalStates, pinUis) => {
  const intensity = getOpticalLedIntensity(cpu, part);
  opticalStates[part.id] = { intensity, isHigh: intensity > 0 };
  const uiEl = pinUis[part.id];
  if (uiEl) {
    uiEl.className = intensity > 0
      ? 'transition-colors duration-75 text-purple-400 drop-shadow-[0_0_5px_rgba(192,132,252,0.8)]'
      : 'transition-colors duration-75 text-zinc-500';
    uiEl.style.opacity = intensity > 0 ? (0.35 + (intensity * 0.65)).toString() : '1';
  }
};

const processUltrasonicSensor = (cpu, part, ultrasonicStates, pinUis) => {
  const state = ultrasonicStates[part.id];
  const isEchoing = state && cpu.cycles >= state.echoStart && cpu.cycles < state.echoEnd;
  const uiEl = pinUis[part.id];
  if (uiEl) {
    uiEl.className = isEchoing
      ? 'transition-colors duration-75 text-rose-400 drop-shadow-[0_0_5px_rgba(251,113,133,0.8)]'
      : 'transition-colors duration-75 text-zinc-500';
  }
};

const processEndEffector = (cpu, part, robot, engine, endEffectorStates, pinUis) => {
  const isHigh = getPinState(cpu, part.pin);
  const state = endEffectorStates[part.id] || (endEffectorStates[part.id] = {
    isHigh: false, constraints: null, target: null, originalGroup: 0, originalFilter: null
  });
  const robCos = Math.cos(robot.angle), robSin = Math.sin(robot.angle);
  const vOffX = robot.plugin?.visualOffsetX || 0, vOffY = robot.plugin?.visualOffsetY || 0;

  if (isHigh && !state.isHigh) {
    const partAngleRad = (part.angle || 0) * (Math.PI / 180);
    const tipLocalXMatter = part.offsetX + Math.cos(partAngleRad) * 20 - vOffX;
    const tipLocalYMatter = part.offsetY + Math.sin(partAngleRad) * 20 - vOffY;
    const tipGlobalX = robot.position.x + (tipLocalXMatter * robCos) - (tipLocalYMatter * robSin);
    const tipGlobalY = robot.position.y + (tipLocalXMatter * robSin) + (tipLocalYMatter * robCos);
    const heldTargets = new Set(Object.values(endEffectorStates).map(s => s?.target).filter(Boolean));
    const validBodies = Matter.Composite.allBodies(engine.world).filter(b => b.plugin?.isGraspable && !b.isStatic && !heldTargets.has(b));
    const grabProbe = Matter.Bodies.rectangle(tipGlobalX, tipGlobalY, 20, 20, { angle: robot.angle + partAngleRad });
    const collisions = Matter.Query.collides(grabProbe, validBodies);

    if (collisions.length > 0) {
      const hitBodies = collisions.map(c => (c.parentA === grabProbe ? c.parentB : c.parentA));
      let target = hitBodies[0], bestDistSq = Infinity;
      for (const candidate of hitBodies) {
        const dx = candidate.position.x - tipGlobalX, dy = candidate.position.y - tipGlobalY;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) { bestDistSq = distSq; target = candidate; }
      }
      state.target = target;
      state.originalGroup = target.collisionFilter.group;
      state.originalFilter = { ...target.collisionFilter };
      target.collisionFilter.mask &= ~ROBOT_CATEGORY;

      const c1 = Matter.Constraint.create({
        bodyA: robot, bodyB: target,
        pointA: { x: tipGlobalX - robot.position.x, y: tipGlobalY - robot.position.y },
        pointB: { x: 0, y: 0 }, stiffness: 0.9, damping: 0.05, length: 0, render: { visible: false }
      });
      const baseGlobalX = robot.position.x + ((part.offsetX - vOffX) * robCos) - ((part.offsetY - vOffY) * robSin);
      const baseGlobalY = robot.position.y + ((part.offsetX - vOffX) * robSin) + ((part.offsetY - vOffY) * robCos);
      const c2 = Matter.Constraint.create({
        bodyA: robot, bodyB: target,
        pointA: { x: baseGlobalX - robot.position.x, y: baseGlobalY - robot.position.y },
        pointB: { x: baseGlobalX - tipGlobalX, y: baseGlobalY - tipGlobalY },
        stiffness: 0.9, damping: 0.05, length: 0, render: { visible: false }
      });
      Matter.World.add(engine.world, [c1, c2]);
      state.constraints = [c1, c2];
    }
  } else if (!isHigh && state.isHigh && state.constraints) {
    releaseEndEffectorState(engine, state);
  }
  state.isHigh = isHigh;
  endEffectorStates[part.id] = state;

  const uiEl = pinUis[part.id];
  if (uiEl) {
    if (state.constraints) uiEl.className = 'transition-colors duration-75 text-violet-400 drop-shadow-[0_0_5px_rgba(167,139,250,0.8)]';
    else if (isHigh) uiEl.className = 'transition-colors duration-75 text-amber-400 drop-shadow-[0_0_5px_rgba(251,191,36,0.8)]';
    else uiEl.className = 'transition-colors duration-75 text-zinc-500';
  }
};

// ==========================================
// 5. MAIN APP CONTROLLER
// ==========================================

const CROSS_COMPILER_ENDPOINT = window.__COMPILER_ENDPOINT__ || 'http://localhost:8080/build';

function App() {
  const initialWorkspaceConfig = getWorkspaceConfig();

  // Dynamic extension state
  const [extensions, setExtensions] = useState([]);
  const [discardedIds, setDiscardedIds] = useState(() => new Set());
  const [extensionsReady, setExtensionsReady] = useState(extensionEntries.length === 0);

  const [tabs, setTabs] = useState(() => {
    try {
      const saved = safeStorageGet('editor-tabs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [{ id: generateId(), name: 'main.ino', content: defaultSourceCode }];
  });

  const [activeTabId, setActiveTabId] = useState(() => safeStorageGet('editor-active-tab') || null);
  const currentTab = tabs.find(t => t.id === activeTabId) || tabs[0];

  const [runtimeLogs, setRuntimeLogs] = useState(['> Simulation environment loaded.']);
  const [hardwareConfig, setHardwareConfig] = useState(initialWorkspaceConfig.hardwareConfig || DEFAULT_WORKSPACE_CONFIG.hardwareConfig);
  const [sceneEntities, setSceneEntities] = useState(initialWorkspaceConfig.sceneEntities || DEFAULT_WORKSPACE_CONFIG.sceneEntities);
  const [isRunning, setIsRunning] = useState(false);

  const [poseInputs, setPoseInputs] = useState(() =>
    formatPoseInputs(initialWorkspaceConfig.originX, initialWorkspaceConfig.originY, initialWorkspaceConfig.originYaw)
  );

  const isRunningRef = useRef(false);
  const hardwareConfigRef = useRef(hardwareConfig);
  const sceneEntitiesRef = useRef(sceneEntities);
  const environmentMapRef = useRef(null);
  const requestRef = useRef(null);
  const runtimeLogRef = useRef(null);
  const uartConsoleRef = useRef(null);
  const sceneRef = useRef(null);
  const engineRef = useRef(null);
  const robotRef = useRef(null);
  const robotAngVelRef = useRef(0);
  const sceneBodiesRef = useRef(new Map());
  const mouseConstraintRef = useRef(null);
  const ultrasonicSensorStatesRef = useRef({});
  const endEffectorStatesRef = useRef({});
  const opticalSensorStatesRef = useRef({});
  const offscreenCanvasRef = useRef(document.createElement('canvas'));
  const offscreenCtxRef = useRef(offscreenCanvasRef.current.getContext('2d', { willReadFrequently: true }));
  const environmentPixelDataRef = useRef(null);
  const environmentMapLoadedRef = useRef(false);
  const canvasSizeRef = useRef({ w: 0, h: 0 });
  const compilationControllerRef = useRef(null);
  const compilationVersionRef = useRef(0);
  const environmentLoadVersionRef = useRef(0);
  const pendingEnvironmentImageRef = useRef(null);

  const uiRefs = useRef({ hud: { portb: null, x: null, y: null, yaw: null }, pins: {}, arena: {} });
  const [environmentMap, setEnvironmentMap] = useState(() => safeStorageGet('environment-map-cache') || null);

  // Load all .jsx extensions from src/Extensions/, discarding any that fail
  useEffect(() => {
    if (extensionEntries.length === 0) return;
    let cancelled = false;

    (async () => {
      const validExtensions = [];
      const loadLogs = [];

      await Promise.all(
        extensionEntries.map(async ([path, loader]) => {
          const shortName = path.replace('./Extensions/', '');
          try {
            const mod = await loader();
            const Component = mod?.default ?? mod?.Extension;
            if (typeof Component !== 'function') {
              throw new Error('No valid React component export found.');
            }
            const rawType = mod?.extensionType ?? Component.extensionType ?? 'ui';
            const type = rawType === 'overlay' || rawType === 'plugin' ? 'overlay' : 'ui';
            validExtensions.push({ id: path, name: shortName, type, Component });
          } catch (err) {
            console.warn(`[Extensions] Failed to load "${path}" — discarding:`, err);
            loadLogs.push(`> Warning: Discarded extension "${shortName}" (${err?.message || 'load error'}).`);
          }
        })
      );

      if (cancelled) return;
      validExtensions.sort((a, b) => a.id.localeCompare(b.id));
      setExtensions(validExtensions);
      if (loadLogs.length > 0) {
        setRuntimeLogs(prev => [...prev, ...loadLogs]);
      }
      setExtensionsReady(true);
    })();

    return () => { cancelled = true; };
  }, []);

  const discardExtensionAtRuntime = useCallback((extId, extName, err) => {
    setDiscardedIds(prev => {
      if (prev.has(extId)) return prev;
      const next = new Set(prev);
      next.add(extId);
      return next;
    });
    setRuntimeLogs(prev => [
      ...prev,
      `> Warning: Discarded extension "${extName}" after runtime error (${err?.message || 'render failure'}).`
    ]);
  }, []);

  const activeUIExtension = extensions.find(ext => ext.type === 'ui' && !discardedIds.has(ext.id)) || null;
  const activeOverlays = extensions.filter(ext => ext.type === 'overlay' && !discardedIds.has(ext.id));
  const activeLayoutKey = activeUIExtension ? activeUIExtension.id : 'fallback';

  const renameTab = useCallback((tabId, rawValue) => {
    setTabs(prev => {
      const target = prev.find(t => t.id === tabId);
      if (!target) return prev;
      const otherNames = new Set(prev.filter(t => t.id !== tabId).map(t => t.name));
      const nextName = sanitizeTabFileName(rawValue, target.name, otherNames);
      return nextName === target.name ? prev : prev.map(t => (t.id === tabId ? { ...t, name: nextName } : t));
    });
  }, []);

  const setSimState = useCallback((state) => {
    isRunningRef.current = state;
    setIsRunning(state);
  }, []);

  const applyRobotPose = useCallback((x, y, yawRad, { moveBody = true, save = false, syncHud = false } = {}) => {
    robotAngVelRef.current = 0;
    const robot = robotRef.current;
    if (moveBody && robot) {
      Matter.Body.setPosition(robot, { x, y });
      Matter.Body.setAngle(robot, yawRad);
      Matter.Body.setVelocity(robot, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(robot, 0);
      robot.force.x = 0; robot.force.y = 0; robot.torque = 0;
    }
    const formatted = formatPoseInputs(x, y, yawRad);
    setPoseInputs(formatted);
    if (syncHud) {
      if (uiRefs.current.hud.x) uiRefs.current.hud.x.innerText = formatted.x;
      if (uiRefs.current.hud.y) uiRefs.current.hud.y.innerText = formatted.y;
      if (uiRefs.current.hud.yaw) uiRefs.current.hud.yaw.innerText = formatted.yaw;
    }
    if (save) {
      const current = getWorkspaceConfig();
      safeStorageSet('workspace-config', JSON.stringify({ ...current, originX: x, originY: y, originYaw: yawRad }));
    }
  }, []);

  const cancelPendingCompilation = useCallback(() => {
    compilationVersionRef.current += 1;
    const controller = compilationControllerRef.current;
    compilationControllerRef.current = null;
    controller?.abort();
  }, []);

  const cancelPendingEnvironmentImage = useCallback(() => {
    environmentLoadVersionRef.current += 1;
    const image = pendingEnvironmentImageRef.current;
    pendingEnvironmentImageRef.current = null;
    if (image) { image.onload = null; image.onerror = null; }
  }, []);

  const stopSimulation = useCallback((shouldLog = true) => {
    cancelPendingCompilation();
    setSimState(false);
    if (requestRef.current != null) { cancelAnimationFrame(requestRef.current); requestRef.current = null; }
    robotAngVelRef.current = 0;
    ultrasonicSensorStatesRef.current = {};
    opticalSensorStatesRef.current = {};
    const engine = engineRef.current;
    if (engine) Object.values(endEffectorStatesRef.current).forEach((s) => releaseEndEffectorState(engine, s));
    endEffectorStatesRef.current = {};
    Object.values(uiRefs.current.pins).forEach((el) => {
      if (el) { el.className = 'transition-colors duration-75 text-zinc-500'; el.style.opacity = '1'; }
    });
    const stopBody = (b) => {
      if (!b || b.isStatic) return;
      Matter.Body.setVelocity(b, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(b, 0);
      b.force.x = 0; b.force.y = 0; b.torque = 0;
    };
    if (engine) Matter.Composite.allBodies(engine.world).forEach(stopBody);
    stopBody(robotRef.current);
    sceneBodiesRef.current.forEach(stopBody);
    if (shouldLog) setRuntimeLogs((prev) => [...prev, '> Simulation stopped.']);
  }, [cancelPendingCompilation, setSimState]);

  const clearSceneBodies = useCallback(() => {
    const engine = engineRef.current;
    if (engine) sceneBodiesRef.current.forEach((b) => Matter.World.remove(engine.world, b));
    sceneBodiesRef.current = new Map();
  }, []);

  const updateEnvironmentPixelMap = useCallback(() => {
    cancelPendingEnvironmentImage();
    const version = environmentLoadVersionRef.current;
    const { w, h } = canvasSizeRef.current;
    const canvas = offscreenCanvasRef.current, ctx = offscreenCtxRef.current;
    environmentPixelDataRef.current = null;
    environmentMapLoadedRef.current = false;
    if (!canvas || !ctx || !Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) {
      environmentMapLoadedRef.current = true;
      return;
    }
    canvas.width = w; canvas.height = h;
    try {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      environmentPixelDataRef.current = ctx.getImageData(0, 0, w, h);
    } catch {
      environmentMapLoadedRef.current = true;
      return;
    }
    const source = environmentMapRef.current;
    if (!source) { environmentMapLoadedRef.current = true; return; }

    const image = new Image();
    pendingEnvironmentImageRef.current = image;
    const isCurrent = () => environmentLoadVersionRef.current === version && pendingEnvironmentImageRef.current === image;
    const finish = () => {
      image.onload = null; image.onerror = null;
      if (pendingEnvironmentImageRef.current === image) pendingEnvironmentImageRef.current = null;
      environmentMapLoadedRef.current = true;
    };
    image.onload = () => {
      if (!isCurrent()) return;
      try {
        ctx.drawImage(image, (w - image.naturalWidth) / 2, (h - image.naturalHeight) / 2);
        environmentPixelDataRef.current = ctx.getImageData(0, 0, w, h);
      } catch { environmentPixelDataRef.current = null; } finally { finish(); }
    };
    image.onerror = () => { if (!isCurrent()) return; environmentPixelDataRef.current = null; finish(); };
    image.crossOrigin = 'anonymous';
    image.src = source;
  }, [cancelPendingEnvironmentImage]);

  useEffect(() => { environmentMapRef.current = environmentMap; updateEnvironmentPixelMap(); }, [environmentMap, updateEnvironmentPixelMap]);
  useEffect(() => { hardwareConfigRef.current = hardwareConfig; }, [hardwareConfig]);
  useEffect(() => { sceneEntitiesRef.current = sceneEntities; }, [sceneEntities]);

  useEffect(() => {
    const current = getWorkspaceConfig();
    safeStorageSet('workspace-config', JSON.stringify({ ...current, hardwareConfig, sceneEntities }));
  }, [hardwareConfig, sceneEntities]);

  useEffect(() => {
    safeStorageSet('editor-tabs', JSON.stringify(tabs));
    safeStorageSet('editor-active-tab', currentTab.id);
  }, [tabs, currentTab.id]);

  useEffect(() => {
    const el = runtimeLogRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [runtimeLogs]);

  const handleEditorChange = (value) => setTabs(prev => prev.map(t => t.id === currentTab.id ? { ...t, content: value } : t));

  const addTab = () => {
    const newId = generateId();
    setTabs(prev => {
      const names = new Set(prev.map(t => t.name));
      let idx = prev.length, candidate = `sketch${idx}.ino`;
      while (names.has(candidate)) { idx += 1; candidate = `sketch${idx}.ino`; }
      return [...prev, { id: newId, name: candidate, content: '' }];
    });
    setActiveTabId(newId);
  };

  const closeTab = (id) => {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex(t => t.id === id);
    const newTabs = tabs.filter(t => t.id !== id);
    setTabs(newTabs);
    if (id === currentTab.id) setActiveTabId(newTabs[Math.min(idx, newTabs.length - 1)].id);
  };

  const handleMapImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const base64Str = ev.target.result;
      setEnvironmentMap(base64Str);
      if (safeStorageSet('environment-map-cache', base64Str)) {
        setRuntimeLogs(prev => [...prev, `> Background image loaded and cached: ${file.name}`]);
      } else {
        setRuntimeLogs(prev => [...prev, `> Background image loaded: ${file.name}`, '> Warning: Background image exceeds local storage quota; caching skipped.']);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  const clearEnvironmentMap = () => {
    setEnvironmentMap(null);
    safeStorageRemove('environment-map-cache');
    setRuntimeLogs(prev => [...prev, '> Background image cleared from workspace.']);
  };

  const exportProject = async () => {
    const zip = new JSZip();
    const codeFolder = zip.folder('code');
    const usedFileNames = new Set();
    tabs.forEach((tab, idx) => {
      const fileName = sanitizeTabFileName(tab.name || `sketch${idx}.ino`, `sketch${idx}.ino`, usedFileNames);
      usedFileNames.add(fileName);
      codeFolder.file(fileName, tab.content);
    });
    if (environmentMap) {
      const base64Data = environmentMap.split(',')[1];
      const ext = (environmentMap.split(';')[0].split(':')[1]?.split('/')[1]) || 'png';
      zip.folder('environment').file(`map.${ext}`, base64Data, { base64: true });
    }
    const currentConfig = getWorkspaceConfig();
    zip.file('workspace.json', JSON.stringify({
      originX: currentConfig.originX, originY: currentConfig.originY, originYaw: currentConfig.originYaw,
      hardwareConfig, sceneEntities
    }, null, 2));
    try {
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url; a.download = 'arduino_project.zip'; a.click();
      URL.revokeObjectURL(url);
      setRuntimeLogs(prev => [...prev, '> Project exported: arduino_project.zip saved.']);
    } catch (err) {
      setRuntimeLogs(prev => [...prev, `> Export failed: ${err.message}`]);
    }
  };

  const importProject = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopSimulation(isRunningRef.current);
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = '';
    try {
      const zip = await JSZip.loadAsync(file);
      const workspaceFile = zip.file('workspace.json');
      if (workspaceFile) {
        const parsed = JSON.parse(await workspaceFile.async('string'));
        const normalizedHardware = parsed.hardwareConfig
          ? {
              ...DEFAULT_WORKSPACE_CONFIG.hardwareConfig,
              ...parsed.hardwareConfig,
              peripherals: Array.isArray(parsed.hardwareConfig.peripherals)
                ? parsed.hardwareConfig.peripherals
                : DEFAULT_WORKSPACE_CONFIG.hardwareConfig.peripherals.map(p => ({ ...p, id: generateId() }))
            }
          : DEFAULT_WORKSPACE_CONFIG.hardwareConfig;
        const nextEntities = Array.isArray(parsed.sceneEntities) ? parsed.sceneEntities : [];
        const originX = Number.isFinite(Number(parsed.originX)) ? Number(parsed.originX) : DEFAULT_WORKSPACE_CONFIG.originX;
        const originY = Number.isFinite(Number(parsed.originY)) ? Number(parsed.originY) : DEFAULT_WORKSPACE_CONFIG.originY;
        const originYaw = Number.isFinite(Number(parsed.originYaw)) ? Number(parsed.originYaw) : DEFAULT_WORKSPACE_CONFIG.originYaw;
        clearSceneBodies();
        setHardwareConfig(normalizedHardware);
        setSceneEntities(nextEntities);
        applyRobotPose(originX, originY, originYaw);
        safeStorageSet('workspace-config', JSON.stringify({
          ...DEFAULT_WORKSPACE_CONFIG, ...parsed, originX, originY, originYaw,
          hardwareConfig: normalizedHardware, sceneEntities: nextEntities
        }));
      }
      const envFolder = zip.folder('environment');
      let mapFile = null;
      if (envFolder) envFolder.forEach((rel, entry) => { if (!entry.dir && rel.startsWith('map.')) mapFile = entry; });
      if (mapFile) {
        const base64 = await mapFile.async('base64');
        const ext = mapFile.name.split('.').pop()?.toLowerCase() || 'png';
        const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
        const dataUrl = `data:${mime};base64,${base64}`;
        setEnvironmentMap(dataUrl);
        if (!safeStorageSet('environment-map-cache', dataUrl)) setRuntimeLogs(prev => [...prev, '> Warning: Map image exceeds local storage quota.']);
      } else {
        setEnvironmentMap(null);
        safeStorageRemove('environment-map-cache');
      }
      const codeFolder = zip.folder('code');
      if (codeFolder) {
        const filePromises = [];
        codeFolder.forEach((rel, entry) => {
          if (!entry.dir) filePromises.push(entry.async('string').then(content => ({ id: generateId(), name: rel, content })));
        });
        const newTabs = await Promise.all(filePromises);
        if (newTabs.length > 0) { setTabs(newTabs); setActiveTabId(newTabs[0].id); }
      }
      setRuntimeLogs(prev => [...prev, '> Project imported successfully. Workspace reconstructed.']);
    } catch (err) {
      setRuntimeLogs(prev => [...prev, `> Error importing project: ${err.message}`]);
    } finally {
      e.target.value = null;
    }
  };

  const importWorkspaceConfig = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopSimulation(isRunningRef.current);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid configuration format.');
        const current = getWorkspaceConfig();
        const nextHardwareConfig = parsed.hardwareConfig
          ? {
              ...DEFAULT_WORKSPACE_CONFIG.hardwareConfig,
              ...parsed.hardwareConfig,
              peripherals: Array.isArray(parsed.hardwareConfig.peripherals)
                ? parsed.hardwareConfig.peripherals
                : DEFAULT_WORKSPACE_CONFIG.hardwareConfig.peripherals.map(p => ({ ...p, id: generateId() }))
            }
          : hardwareConfigRef.current;
        const nextSceneEntities = Array.isArray(parsed.sceneEntities) ? parsed.sceneEntities : sceneEntitiesRef.current;
        const hasX = parsed.originX !== undefined && Number.isFinite(Number(parsed.originX));
        const hasY = parsed.originY !== undefined && Number.isFinite(Number(parsed.originY));
        const hasYaw = parsed.originYaw !== undefined && Number.isFinite(Number(parsed.originYaw));
        const nextX = hasX ? Number(parsed.originX) : current.originX;
        const nextY = hasY ? Number(parsed.originY) : current.originY;
        const nextYaw = hasYaw ? Number(parsed.originYaw) : current.originYaw;
        if (parsed.hardwareConfig) setHardwareConfig(nextHardwareConfig);
        if (Array.isArray(parsed.sceneEntities)) { clearSceneBodies(); setSceneEntities(nextSceneEntities); }
        if (hasX || hasY || hasYaw) applyRobotPose(nextX, nextY, nextYaw);
        safeStorageSet('workspace-config', JSON.stringify({
          ...current, ...parsed, originX: nextX, originY: nextY, originYaw: nextYaw,
          hardwareConfig: nextHardwareConfig, sceneEntities: nextSceneEntities
        }));
        setRuntimeLogs(prev => [...prev, '> Board configuration imported. Workspace environment reconstructed.']);
      } catch {
        setRuntimeLogs(prev => [...prev, '> Error: Malformed or invalid configuration file.']);
      } finally {
        e.target.value = null;
      }
    };
    reader.onerror = () => { setRuntimeLogs(prev => [...prev, '> Error: Failed to read configuration file.']); e.target.value = null; };
    reader.readAsText(file);
  };

  const restoreFactoryDefaults = () => {
    stopSimulation(isRunningRef.current);
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = '';
    safeStorageRemove('editor-tabs');
    safeStorageRemove('editor-active-tab');
    const baseHardwareConfig = {
      baseLinkW: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.baseLinkW,
      baseLinkH: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.baseLinkH,
      baseLinkColor: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.baseLinkColor,
      peripherals: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.peripherals.map(p => ({ ...p, id: generateId() }))
    };
    clearSceneBodies();
    setHardwareConfig(baseHardwareConfig);
    setSceneEntities(DEFAULT_WORKSPACE_CONFIG.sceneEntities);
    const newMainTab = { id: generateId(), name: 'main.ino', content: defaultSourceCode };
    setTabs([newMainTab]);
    setActiveTabId(newMainTab.id);
    applyRobotPose(DEFAULT_WORKSPACE_CONFIG.originX, DEFAULT_WORKSPACE_CONFIG.originY, DEFAULT_WORKSPACE_CONFIG.originYaw);
    if (uiRefs.current.hud.portb) uiRefs.current.hud.portb.innerText = '00000000';
    safeStorageSet('workspace-config', JSON.stringify({ ...DEFAULT_WORKSPACE_CONFIG, hardwareConfig: baseHardwareConfig }));
    setRuntimeLogs(prev => [...prev, '> Local cache cleared. Sketch and board configuration restored to defaults.']);
  };

  const rebuildKinematicChain = useCallback((buildConfig, initialX = 200, initialY = 200, initialYaw = 0) => {
    if (!engineRef.current) return;
    Object.values(endEffectorStatesRef.current).forEach((s) => releaseEndEffectorState(engineRef.current, s));
    let x = initialX, y = initialY, yaw = initialYaw;
    if (robotRef.current) {
      x = robotRef.current.position.x; y = robotRef.current.position.y; yaw = robotRef.current.angle;
      Matter.World.remove(engineRef.current.world, robotRef.current);
    }
    const w = Math.max(10, buildConfig.baseLinkW || 50), h = Math.max(10, buildConfig.baseLinkH || 30);
    const robotCollisionFilter = { group: ROBOT_GROUP, category: ROBOT_CATEGORY, mask: 0xffffffff };
    const partsArray = [Matter.Bodies.rectangle(0, 0, w, h, {
      render: { fillStyle: buildConfig.baseLinkColor || DEFAULT_COLORS.base_link },
      collisionFilter: robotCollisionFilter
    })];

    buildConfig.peripherals.forEach(p => {
      let pW = 6, pH = 6;
      if (p.type === 'dc_motor') { pW = 14; pH = 6; }
      else if (p.type === 'ultrasonic_sensor') { pW = 6; pH = 12; }
      else if (p.type === 'grabber') { pW = 10; pH = 8; }
      else if (p.type === 'rgb_sensor') { pW = 8; pH = 10; }
      partsArray.push(Matter.Bodies.rectangle(p.offsetX, p.offsetY, pW, pH, {
        angle: (p.angle || 0) * (Math.PI / 180),
        density: 1e-9,
        isSensor: p.type === 'ultrasonic_sensor' || p.type === 'ir_led_sensor' || p.type === 'rgb_sensor',
        render: { fillStyle: p.color || DEFAULT_COLORS[p.type] || '#ffffff' },
        collisionFilter: robotCollisionFilter
      }));
    });

    const robot = Matter.Body.create({ parts: partsArray, collisionFilter: robotCollisionFilter });
    robot.frictionAir = 0.1;
    Matter.Body.setInertia(robot, Infinity);
    const visualOffsetX = robot.position.x, visualOffsetY = robot.position.y;
    Matter.Body.setPosition(robot, { x, y });
    Matter.Body.setAngle(robot, yaw);
    robot.plugin = { ...(robot.plugin || {}), visualOffsetX, visualOffsetY };
    robotAngVelRef.current = 0;
    robotRef.current = robot;
    Matter.World.add(engineRef.current.world, robot);
  }, []);

  const rebuildScenePhysics = useCallback((entities) => {
    if (!engineRef.current) return;
    const currentBodies = sceneBodiesRef.current;
    const newEntityIds = new Set(entities.map(e => e.id));
    currentBodies.forEach((b, id) => {
      if (!newEntityIds.has(id)) {
        Object.values(endEffectorStatesRef.current).forEach(s => { if (s.target === b) releaseEndEffectorState(engineRef.current, s); });
        Matter.World.remove(engineRef.current.world, b);
        currentBodies.delete(id);
      }
    });
    const nextBodies = new Map();
    entities.forEach(entity => {
      let body = currentBodies.get(entity.id);
      const w = Math.max(5, Number.isFinite(Number(entity.w)) ? Number(entity.w) : 20);
      const h = Math.max(5, Number.isFinite(Number(entity.h)) ? Number(entity.h) : 20);
      const entityColor = entity.color || (entity.isStatic ? DEFAULT_COLORS.static_body : DEFAULT_COLORS.dynamic_body);
      if (!body) {
        body = Matter.Bodies.rectangle(entity.x, entity.y, w, h, {
          isStatic: entity.isStatic, angle: (entity.angle || 0) * (Math.PI / 180),
          friction: 0.5, restitution: 0.2, render: { fillStyle: entityColor },
          plugin: { id: entity.id, isGraspable: !!entity.isGraspable, w, h, isStatic: entity.isStatic, isSensor: false }
        });
        Matter.World.add(engineRef.current.world, body);
      } else if (body.plugin.w !== w || body.plugin.h !== h || body.plugin.isStatic !== entity.isStatic) {
        Object.values(endEffectorStatesRef.current).forEach(s => { if (s.target === body) releaseEndEffectorState(engineRef.current, s); });
        const { position: pos, angle, velocity: vel, angularVelocity: angVel } = body;
        Matter.World.remove(engineRef.current.world, body);
        body = Matter.Bodies.rectangle(pos.x, pos.y, w, h, {
          isStatic: entity.isStatic, angle, friction: 0.5, restitution: 0.2, render: { fillStyle: entityColor },
          plugin: { id: entity.id, isGraspable: !!entity.isGraspable, w, h, isSensor: false, isStatic: entity.isStatic }
        });
        if (!entity.isStatic) { Matter.Body.setVelocity(body, vel); Matter.Body.setAngularVelocity(body, angVel); }
        Matter.World.add(engineRef.current.world, body);
      } else {
        body.render.fillStyle = entityColor;
        body.plugin.isGraspable = !!entity.isGraspable;
      }
      nextBodies.set(entity.id, body);
    });
    sceneBodiesRef.current = nextBodies;
  }, []);

  useEffect(() => { if (engineRef.current) rebuildKinematicChain(hardwareConfig); }, [hardwareConfig, rebuildKinematicChain]);
  useEffect(() => { if (engineRef.current) rebuildScenePhysics(sceneEntities); }, [sceneEntities, rebuildScenePhysics]);

  useEffect(() => {
    if (!extensionsReady || !sceneRef.current) return;
    sceneRef.current.querySelectorAll('canvas').forEach(c => c.remove());

    const engine = Matter.Engine.create({ positionIterations: 16, velocityIterations: 16 });
    engine.world.gravity.y = 0;
    engineRef.current = engine;

    const initWidth = sceneRef.current.clientWidth, initHeight = sceneRef.current.clientHeight;
    const render = Matter.Render.create({
      element: sceneRef.current,
      engine,
      options: { width: initWidth, height: initHeight, wireframes: false, background: 'transparent' }
    });
    canvasSizeRef.current = { w: initWidth, h: initHeight };
    updateEnvironmentPixelMap();

    const initConf = getWorkspaceConfig();
    const buildWalls = (w, h) => [
      Matter.Bodies.rectangle(w / 2, 0, w, 20, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
      Matter.Bodies.rectangle(w / 2, h, w, 20, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
      Matter.Bodies.rectangle(0, h / 2, 20, h, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
      Matter.Bodies.rectangle(w, h / 2, 20, h, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } })
    ];
    let walls = buildWalls(render.options.width, render.options.height);

    const mouse = Matter.Mouse.create(render.canvas);
    const mouseConstraint = Matter.MouseConstraint.create(engine, { mouse, constraint: { stiffness: 0.2, render: { visible: false } } });
    mouseConstraintRef.current = mouseConstraint;
    render.mouse = mouse;
    Matter.World.add(engine.world, [mouseConstraint, ...walls]);

    rebuildKinematicChain(hardwareConfigRef.current, initConf.originX, initConf.originY, initConf.originYaw);
    rebuildScenePhysics(sceneEntitiesRef.current);

    const handleEndDrag = (event) => {
      const draggedBody = event?.body;
      if (!draggedBody) return;
      const isRobotDragged = Boolean(robotRef.current && (draggedBody === robotRef.current || robotRef.current.parts.includes(draggedBody)));
      if (isRobotDragged) robotAngVelRef.current = 0;
      if (!isRunningRef.current && !draggedBody.isStatic) {
        Matter.Body.setVelocity(draggedBody, { x: 0, y: 0 });
        Matter.Body.setAngularVelocity(draggedBody, 0);
      }
      if (isRunningRef.current) return;
      if (isRobotDragged && robotRef.current) {
        applyRobotPose(robotRef.current.position.x, robotRef.current.position.y, robotRef.current.angle, { moveBody: false, save: true });
      }
      for (const [id, body] of sceneBodiesRef.current.entries()) {
        if (body === draggedBody || body.parts?.includes(draggedBody)) {
          setSceneEntities(prev => prev.map(e => (e.id === id ? { ...e, x: body.position.x, y: body.position.y, angle: body.angle * (180 / Math.PI) } : e)));
          break;
        }
      }
    };

    const handleAfterUpdate = () => {
      if (robotRef.current) {
        const r = robotRef.current;
        const normalizedDeg = (((r.angle * (180 / Math.PI)) % 360) + 360) % 360;
        if (uiRefs.current.hud.x) uiRefs.current.hud.x.innerText = Math.round(r.position.x);
        if (uiRefs.current.hud.y) uiRefs.current.hud.y.innerText = Math.round(r.position.y);
        if (uiRefs.current.hud.yaw) uiRefs.current.hud.yaw.innerText = normalizedDeg.toFixed(2);
      }
      sceneBodiesRef.current.forEach((body, id) => {
        if (!sceneEntitiesRef.current.some(e => e.id === id)) return;
        const deg = (((body.angle * (180 / Math.PI)) % 360) + 360) % 360;
        const elX = uiRefs.current.arena[`x-${id}`], elY = uiRefs.current.arena[`y-${id}`], elAng = uiRefs.current.arena[`ang-${id}`];
        if (elX && document.activeElement !== elX) elX.value = Math.round(body.position.x);
        if (elY && document.activeElement !== elY) elY.value = Math.round(body.position.y);
        if (elAng && document.activeElement !== elAng) elAng.value = deg.toFixed(2);
      });
    };

    const handleAfterRender = () => {
      if (!robotRef.current || !engineRef.current) return;
      const validBodies = Matter.Composite.allBodies(engineRef.current.world).filter(
        b => b !== robotRef.current && !robotRef.current.parts.includes(b) && !b.plugin?.isSensor
      );
      renderRobotAssembly(
        render.context, robotRef.current, hardwareConfigRef.current,
        { endEffector: endEffectorStatesRef.current, optical: opticalSensorStatesRef.current, ultrasonic: ultrasonicSensorStatesRef.current },
        engineRef.current, validBodies
      );
    };

    Matter.Events.on(mouseConstraint, 'enddrag', handleEndDrag);
    Matter.Events.on(engine, 'afterUpdate', handleAfterUpdate);
    Matter.Events.on(render, 'afterRender', handleAfterRender);
    Matter.Render.run(render);

    let isActive = true, idleRafId = null, lastIdleTime = performance.now();
    const idleLoop = (ts) => {
      if (!isActive) return;
      const dt = ts - lastIdleTime;
      lastIdleTime = ts;
      if (!isRunningRef.current && engineRef.current && dt > 0) Matter.Engine.update(engineRef.current, Math.min(dt, 32));
      idleRafId = requestAnimationFrame(idleLoop);
    };
    idleRafId = requestAnimationFrame(idleLoop);

    let resizeTimeout;
    const resizeObserver = new ResizeObserver((entries) => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (render.canvas && width > 0 && height > 0 && (canvasSizeRef.current.w !== width || canvasSizeRef.current.h !== height)) {
            render.canvas.width = width; render.canvas.height = height;
            render.options.width = width; render.options.height = height;
            canvasSizeRef.current = { w: width, h: height };
            updateEnvironmentPixelMap();
            walls.forEach(w => Matter.World.remove(engine.world, w));
            walls = buildWalls(width, height);
            Matter.World.add(engine.world, walls);
          }
        }
      }, 150);
    });
    resizeObserver.observe(sceneRef.current);

    return () => {
      isActive = false;
      cancelPendingCompilation();
      cancelPendingEnvironmentImage();
      clearTimeout(resizeTimeout);
      if (idleRafId != null) cancelAnimationFrame(idleRafId);
      if (requestRef.current != null) { cancelAnimationFrame(requestRef.current); requestRef.current = null; }
      isRunningRef.current = false;
      resizeObserver.disconnect();
      Matter.Events.off(mouseConstraint, 'enddrag', handleEndDrag);
      Matter.Events.off(engine, 'afterUpdate', handleAfterUpdate);
      Matter.Events.off(render, 'afterRender', handleAfterRender);
      Matter.Render.stop(render);
      render.canvas?.remove();
      Matter.Engine.clear(engine);
      canvasSizeRef.current = { w: 0, h: 0 };
      sceneBodiesRef.current = new Map();
      endEffectorStatesRef.current = {};
      ultrasonicSensorStatesRef.current = {};
      opticalSensorStatesRef.current = {};
      mouseConstraintRef.current = null;
      robotRef.current = null;
      robotAngVelRef.current = 0;
      engineRef.current = null;
    };
  }, [
    extensionsReady, activeLayoutKey, rebuildKinematicChain, rebuildScenePhysics,
    updateEnvironmentPixelMap, cancelPendingCompilation, cancelPendingEnvironmentImage, applyRobotPose
  ]);

  const getEntityPose = useCallback((entity) => {
    const body = sceneBodiesRef.current.get(entity.id);
    const x = body ? body.position.x : entity.x;
    const y = body ? body.position.y : entity.y;
    const deg = body ? body.angle * (180 / Math.PI) : Number(entity.angle) || 0;
    return { x, y, angleDeg: ((deg % 360) + 360) % 360 };
  }, []);

  const addSceneEntity = () => setSceneEntities(prev => [...prev, { id: generateId(), name: 'New Rigid Body', x: 300, y: 300, w: 40, h: 40, isStatic: false, isGraspable: true, angle: 0, color: DEFAULT_COLORS.dynamic_body }]);
  const removeSceneEntity = (id) => setSceneEntities(prev => prev.filter(e => e.id !== id));

  const updateSceneEntity = (id, key, value) => {
    let val = value;
    if (key !== 'name' && key !== 'isStatic' && key !== 'isGraspable' && key !== 'color') {
      if (typeof val === 'string' && val.trim() === '') return;
      val = Number(val);
      if (!Number.isFinite(val)) return;
      if (key === 'w' || key === 'h') val = Math.max(5, val);
    }
    const body = sceneBodiesRef.current.get(id);
    if (body) {
      if (key === 'x' || key === 'y') {
        Matter.Body.setPosition(body, { x: key === 'x' ? val : body.position.x, y: key === 'y' ? val : body.position.y });
        if (!body.isStatic) { Matter.Body.setVelocity(body, { x: 0, y: 0 }); Matter.Body.setAngularVelocity(body, 0); }
      } else if (key === 'angle') {
        Matter.Body.setAngle(body, val * (Math.PI / 180));
        if (!body.isStatic) { Matter.Body.setVelocity(body, { x: 0, y: 0 }); Matter.Body.setAngularVelocity(body, 0); }
      }
    }
    setSceneEntities(prev => prev.map(e => (e.id === id ? (key === 'isStatic' && val === true ? { ...e, isStatic: true, isGraspable: false } : { ...e, [key]: val }) : e)));
  };

  const addPeripheral = (type) => {
    setHardwareConfig(prev => {
      const p = { id: generateId(), type, offsetX: 0, offsetY: 0, angle: 0, color: DEFAULT_COLORS[type] };
      if (type === 'dc_motor') Object.assign(p, { name: 'New DC Motor', pin: 9, directionPin: 7 });
      else if (type === 'ultrasonic_sensor') Object.assign(p, { name: 'New Ultrasonic Sensor', triggerPin: 3, echoPin: 2, offsetX: 25, range: 400 });
      else if (type === 'ir_led_sensor') Object.assign(p, { name: 'New IR LED Sensor', pin: 14, ledPin: -1, offsetX: 25, measureMode: 'surface' });
      else if (type === 'grabber') Object.assign(p, { name: 'New Gripper', pin: 5, offsetX: 25 });
      else if (type === 'rgb_sensor') Object.assign(p, { name: 'New RGB Sensor', pinR: 14, pinG: 15, pinB: 16, offsetX: 25, measureMode: 'surface' });
      return { ...prev, peripherals: [...prev.peripherals, p] };
    });
  };

  const removePeripheral = (id) => {
    if (endEffectorStatesRef.current[id]) {
      releaseEndEffectorState(engineRef.current, endEffectorStatesRef.current[id]);
      delete endEffectorStatesRef.current[id];
    }
    delete ultrasonicSensorStatesRef.current[id];
    delete opticalSensorStatesRef.current[id];
    setHardwareConfig(prev => ({ ...prev, peripherals: prev.peripherals.filter(p => p.id !== id) }));
  };

  const updatePeripheral = (id, key, value) => {
    setHardwareConfig(prev => ({
      ...prev,
      peripherals: prev.peripherals.map(p => {
        if (p.id !== id) return p;
        let val = value;
        if (key !== 'name' && key !== 'color' && key !== 'measureMode') {
          val = Number(val);
          if (isNaN(val)) val = 0;
          if (key === 'range') val = Math.max(0, val);
        }
        return { ...p, [key]: val };
      })
    }));
  };

  const updateBaseLink = (key, value) => setHardwareConfig(prev => ({ ...prev, [key]: key === 'baseLinkColor' ? value : Math.max(10, Number(value) || 10) }));

  const injectPoseOverride = () => {
    if (!robotRef.current) return;
    const parseField = (raw, fb) => { const t = String(raw ?? '').trim(); if (!t) return fb; const n = Number(t); return Number.isFinite(n) ? n : fb; };
    const x = parseField(poseInputs.x, robotRef.current.position.x);
    const y = parseField(poseInputs.y, robotRef.current.position.y);
    const yawDeg = parseField(poseInputs.yaw, robotRef.current.angle * (180 / Math.PI));
    applyRobotPose(x, y, yawDeg * (Math.PI / 180), { save: true, syncHud: true });
    setRuntimeLogs(prev => [...prev, `> Robot position updated: [X:${Math.round(x)}, Y:${Math.round(y)}, Yaw:${yawDeg}°]`]);
  };

  const hardResetSimulation = () => {
    stopSimulation();
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = '';
    const conf = getWorkspaceConfig();
    setSceneEntities(conf.sceneEntities || []);
    clearSceneBodies();
    rebuildScenePhysics(conf.sceneEntities || []);
    applyRobotPose(conf.originX, conf.originY, conf.originYaw);
    if (uiRefs.current.hud.portb) uiRefs.current.hud.portb.innerText = '00000000';
    setRuntimeLogs(['> Board reset. Environment reloaded. Robot returned to saved origin.']);
  };

  const initializeVirtualCPU = (hexData) => {
    try {
      if (requestRef.current) { cancelAnimationFrame(requestRef.current); requestRef.current = null; }
      setRuntimeLogs(prev => [...prev, '> Allocating flash memory...']);
      const program = new Uint16Array(16384);
      loadHex(hexData, new Uint8Array(program.buffer));
      const cpu = new CPU(program);
      const io = initializeGPIO(cpu);
      new AVRTimer(cpu, timer0Config);
      new AVRTimer(cpu, timer1Config);
      new AVRTimer(cpu, timer2Config);
      const usart = new AVRUSART(cpu, usart0Config, CPU_CLOCK_HZ);

      const analogValues = new Uint16Array(8);
      const opticalChannelEntries = new Array(8).fill(null);
      const externalPinStates = {};
      let prevSensorExternalPins = new Set();

      const findHitBodyAlongRay = (x, y, angle, maxRange, validBodies) => {
        if (!validBodies?.length) return null;
        for (let d = 0; d <= maxRange; d += 2) {
          const hits = Matter.Query.point(validBodies, { x: x + Math.cos(angle) * d, y: y + Math.sin(angle) * d });
          if (hits.length > 0) return hits[0];
        }
        return null;
      };

      const sampleSurfaceRGB = (x, y) => {
        const img = environmentPixelDataRef.current;
        if (!img || !environmentMapLoadedRef.current) return { r: 1023, g: 1023, b: 1023 };
        const ix = Math.floor(x), iy = Math.floor(y);
        if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return { r: 1023, g: 1023, b: 1023 };
        const idx = (iy * img.width + ix) * 4;
        if (img.data[idx + 3] < 16) return { r: 1023, g: 1023, b: 1023 };
        return {
          r: Math.round((img.data[idx] / 255) * 1023),
          g: Math.round((img.data[idx + 1] / 255) * 1023),
          b: Math.round((img.data[idx + 2] / 255) * 1023)
        };
      };

      const sampleSurfaceAnalog = (x, y) => {
        const img = environmentPixelDataRef.current;
        if (!img || !environmentMapLoadedRef.current) return 1023;
        const ix = Math.floor(x), iy = Math.floor(y);
        if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return 1023;
        const idx = (iy * img.width + ix) * 4;
        if (img.data[idx + 3] < 16) return 1023;
        const lum = 0.299 * img.data[idx] + 0.587 * img.data[idx + 1] + 0.114 * img.data[idx + 2];
        return Math.max(0, Math.min(1023, Math.round((lum / 255) * 1023)));
      };

      const sampleObjectAnalog = (x, y, angle, maxRange, validBodies) => {
        const hitBody = findHitBodyAlongRay(x, y, angle, maxRange, validBodies);
        if (!hitBody) return 0;
        const rgb = parseColorToRGB(hitBody.render?.fillStyle || (hitBody.plugin?.isStatic ? DEFAULT_COLORS.static_body : DEFAULT_COLORS.dynamic_body));
        if (!rgb) return 0;
        return Math.max(0, Math.min(1023, Math.round(((0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255) * 1023)));
      };

      const sampleObjectRGB = (x, y, angle, maxRange, validBodies) => {
        const hitBody = findHitBodyAlongRay(x, y, angle, maxRange, validBodies);
        if (!hitBody) return { r: 0, g: 0, b: 0 };
        const rgb = parseColorToRGB(hitBody.render?.fillStyle || (hitBody.plugin?.isStatic ? DEFAULT_COLORS.static_body : DEFAULT_COLORS.dynamic_body));
        if (!rgb) return { r: 0, g: 0, b: 0 };
        return { r: Math.round((rgb.r / 255) * 1023), g: Math.round((rgb.g / 255) * 1023), b: Math.round((rgb.b / 255) * 1023) };
      };

      const updateAnalogSensors = (cachedValidBodies) => {
        const robot = robotRef.current;
        if (!robot || !engineRef.current) return;
        const validBodies = cachedValidBodies || Matter.Composite.allBodies(engineRef.current.world).filter(
          b => b !== robot && !robot.parts.includes(b) && !b.plugin?.isSensor
        );
        const vOffX = robot.plugin?.visualOffsetX || 0, vOffY = robot.plugin?.visualOffsetY || 0;
        const peripherals = hardwareConfigRef.current?.peripherals || [];
        analogValues.fill(0);
        opticalChannelEntries.fill(null);
        const nextSensorExternalPins = new Set();
        const cos = Math.cos(robot.angle), sin = Math.sin(robot.angle);

        peripherals.forEach(p => {
          if (p.type === 'ir_led_sensor') {
            const pAngleRad = robot.angle + (p.angle || 0) * (Math.PI / 180);
            const localX = p.offsetX - vOffX, localY = p.offsetY - vOffY;
            const sampleX = robot.position.x + localX * cos - localY * sin;
            const sampleY = robot.position.y + localX * sin + localY * cos;
            const rawReflectance = getMeasureMode(p) === 'object'
              ? sampleObjectAnalog(sampleX, sampleY, pAngleRad, OBJECT_SENSOR_RANGE, validBodies)
              : sampleSurfaceAnalog(sampleX, sampleY);
            const value = Math.round(rawReflectance * getOpticalLedIntensity(cpu, p));

            if (p.pin >= 14 && p.pin <= 19) {
              const ch = p.pin - 14;
              analogValues[ch] = value;
              opticalChannelEntries[ch] = { sensor: p, rawReflectance };
            }
            const controlPin = getOpticalControlPin(p);
            if (Number.isInteger(p.pin) && p.pin >= 0 && p.pin <= 19 && p.pin !== controlPin && isPinInput(cpu, p.pin)) {
              setExternalPin(cpu, p.pin, value >= 512, externalPinStates);
              nextSensorExternalPins.add(p.pin);
            }
          } else if (p.type === 'rgb_sensor') {
            const pAngleRad = robot.angle + (p.angle || 0) * (Math.PI / 180);
            const localX = p.offsetX - vOffX, localY = p.offsetY - vOffY;
            const sampleX = robot.position.x + localX * cos - localY * sin;
            const sampleY = robot.position.y + localX * sin + localY * cos;
            const rgb = getMeasureMode(p) === 'object'
              ? sampleObjectRGB(sampleX, sampleY, pAngleRad, OBJECT_SENSOR_RANGE, validBodies)
              : sampleSurfaceRGB(sampleX, sampleY);

            for (const [pin, val] of [[p.pinR, rgb.r], [p.pinG, rgb.g], [p.pinB, rgb.b]]) {
              if (pin >= 14 && pin <= 19) analogValues[pin - 14] = val;
              else if (Number.isInteger(pin) && pin >= 0 && pin <= 13 && isPinInput(cpu, pin)) {
                setExternalPin(cpu, pin, val >= 512, externalPinStates);
                nextSensorExternalPins.add(pin);
              }
            }
          }
        });

        for (const oldPin of prevSensorExternalPins) {
          if (!nextSensorExternalPins.has(oldPin)) setExternalPin(cpu, oldPin, false, externalPinStates);
        }
        prevSensorExternalPins = nextSensorExternalPins;
      };

      setCPUWriteHook(cpu, 0x7A, (value) => {
        const oldVal = cpu.data[0x7A];
        const aden = (value & 0x80) !== 0, adsc = (value & 0x40) !== 0, oldAdsc = (oldVal & 0x40) !== 0;
        let nextAdcsra = (value & 0x10) ? (value & ~0x10) : ((value & ~0x10) | (oldVal & 0x10));
        if ((value & 0x10) && typeof cpu.clearInterrupt === 'function') cpu.clearInterrupt(ADC_INTERRUPT, true);
        if (adsc && !oldAdsc) {
          if (!aden) {
            nextAdcsra &= ~0x40;
            cpu.data[0x7A] = nextAdcsra;
            cpu.updateInterruptEnable?.(ADC_INTERRUPT, nextAdcsra);
            return true;
          }
          const channel = cpu.data[0x7C] & 0x0F;
          let val = channel < 8 ? analogValues[channel] : 0;
          const liveOptical = channel < 8 ? opticalChannelEntries[channel] : null;
          if (liveOptical) {
            val = Math.round(liveOptical.rawReflectance * getOpticalLedIntensity(cpu, liveOptical.sensor));
            analogValues[channel] = val;
          }
          if ((cpu.data[0x7C] & 0x20) !== 0) {
            cpu.data[0x78] = (val << 6) & 0xff;
            cpu.data[0x79] = (val >> 2) & 0xff;
          } else {
            cpu.data[0x78] = val & 0xff;
            cpu.data[0x79] = (val >> 8) & 0x03;
          }
          nextAdcsra &= ~0x40;
          cpu.data[0x7A] = nextAdcsra;
          if (typeof cpu.setInterruptFlag === 'function') cpu.setInterruptFlag(ADC_INTERRUPT);
          else cpu.data[0x7A] |= 0x10;
          return true;
        }
        cpu.data[0x7A] = nextAdcsra;
        cpu.updateInterruptEnable?.(ADC_INTERRUPT, nextAdcsra);
        return true;
      });

      let frameValidBodies = [];
      const handleUltrasonicPortChange = (port, firstPin, count) => {
        const robot = robotRef.current;
        if (!robot) return;
        const peripherals = hardwareConfigRef.current?.peripherals || [];
        const lastPin = firstPin + count - 1;
        for (const p of peripherals) {
          if (p.type !== 'ultrasonic_sensor') continue;
          const trigPin = p.triggerPin;
          if (!Number.isInteger(trigPin) || trigPin < firstPin || trigPin > lastPin) continue;
          const isTrigHigh = port.pinState(trigPin - firstPin) === PinState.High;
          const maxRange = getUltrasonicMaxRange(p.range);
          const state = ultrasonicSensorStatesRef.current[p.id] || {
            lastTrig: false, lastTrigPin: trigPin, echoStart: 0, echoEnd: 0, lastDist: maxRange, lastEchoPin: p.echoPin, wasEchoing: null
          };
          if (state.lastTrigPin !== trigPin) { state.lastTrig = isTrigHigh; state.lastTrigPin = trigPin; }
          if (state.lastTrig && !isTrigHigh) {
            const robCos = Math.cos(robot.angle), robSin = Math.sin(robot.angle);
            const localX = p.offsetX - (robot.plugin?.visualOffsetX || 0);
            const localY = p.offsetY - (robot.plugin?.visualOffsetY || 0);
            const sensorGlobalX = robot.position.x + (localX * robCos) - (localY * robSin);
            const sensorGlobalY = robot.position.y + (localX * robSin) + (localY * robCos);
            const pAngleRad = robot.angle + (p.angle || 0) * (Math.PI / 180);
            let hitDist = maxRange;
            for (let d = 2; d <= maxRange; d += 2) {
              if (Matter.Query.point(frameValidBodies, { x: sensorGlobalX + Math.cos(pAngleRad) * d, y: sensorGlobalY + Math.sin(pAngleRad) * d }).length > 0) {
                hitDist = d;
                break;
              }
            }
            state.lastDist = hitDist;
            state.echoStart = cpu.cycles + (250 * CPU_CLOCK_MHZ);
            state.echoEnd = state.echoStart + ((hitDist / PIXELS_PER_CM) * 58 * CPU_CLOCK_MHZ);
          }
          state.lastTrig = isTrigHigh;
          ultrasonicSensorStatesRef.current[p.id] = state;
        }
      };

      io.portD.addListener(() => handleUltrasonicPortChange(io.portD, 0, 8));
      io.portB.addListener(() => handleUltrasonicPortChange(io.portB, 8, 6));
      io.portC.addListener(() => handleUltrasonicPortChange(io.portC, 14, 6));

      const serialBytes = [];
      const serialDecoder = new TextDecoder('utf-8', { fatal: false });
      let lastSerialCharWasCR = false;

      usart.onByteTransmit = (byte) => {
        const u2x0 = (cpu.data[0xC0] & 2) ? 8 : 16;
        const ubrr = cpu.data[0xC4] | (cpu.data[0xC5] << 8);
        const actualBaud = Math.round(CPU_CLOCK_HZ / (u2x0 * (ubrr + 1)));
        if (Math.abs(actualBaud - BAUD_RATE) / BAUD_RATE <= 0.05) serialBytes.push(byte);
      };

      setSimState(true);
      setRuntimeLogs(prev => [...prev, '> Uploading sketch to virtual board...', '> Running setup()...', '> Running loop()...']);

      let lastFrameTime = performance.now();
      const executeFrame = (timestamp) => {
        if (!isRunningRef.current) return;
        try {
          const engine = engineRef.current, frameRobot = robotRef.current;
          if (!engine || !frameRobot) {
            lastFrameTime = timestamp;
            requestRef.current = requestAnimationFrame(executeFrame);
            return;
          }

          const cappedDelta = Math.min(Math.max(0, timestamp - lastFrameTime), 20);
          lastFrameTime = timestamp;
          const frameStartCycle = cpu.cycles;
          const targetCycle = frameStartCycle + Math.floor(cappedDelta * (CPU_CLOCK_HZ / 1000));
          const startTime = performance.now();

          const validBodies = Matter.Composite.allBodies(engine.world).filter(
            b => b !== frameRobot && !frameRobot.parts.includes(b) && !b.plugin?.isSensor
          );
          frameValidBodies = validBodies;

          const ultrasonicSensors = (hardwareConfigRef.current?.peripherals || []).filter(p => p.type === 'ultrasonic_sensor');
          const activeUltrasonicIds = new Set(ultrasonicSensors.map(p => p.id));
          for (const [id, state] of Object.entries(ultrasonicSensorStatesRef.current)) {
            if (!activeUltrasonicIds.has(id)) {
              if (state.wasEchoing && state.lastEchoPin !== undefined) setExternalPin(cpu, state.lastEchoPin, false, externalPinStates);
              delete ultrasonicSensorStatesRef.current[id];
            }
          }

          updateAnalogSensors(validBodies);

          for (let i = 0; cpu.cycles < targetCycle; i++) {
            if ((i & 4095) === 0 && performance.now() - startTime >= 8) break;
            if (i % 16 === 0 && ultrasonicSensors.length > 0) {
              const cycle = cpu.cycles;
              for (const sd of ultrasonicSensors) {
                let state = ultrasonicSensorStatesRef.current[sd.id];
                if (!state) {
                  state = { lastTrig: false, lastTrigPin: sd.triggerPin, echoStart: 0, echoEnd: 0, lastDist: getUltrasonicMaxRange(sd.range), lastEchoPin: sd.echoPin, wasEchoing: null };
                  ultrasonicSensorStatesRef.current[sd.id] = state;
                }
                if (state.lastEchoPin !== sd.echoPin) {
                  if (state.wasEchoing && state.lastEchoPin !== undefined) setExternalPin(cpu, state.lastEchoPin, false, externalPinStates);
                  state.lastEchoPin = sd.echoPin;
                  state.wasEchoing = null;
                }
                const isEchoing = cycle >= state.echoStart && cycle < state.echoEnd;
                if (state.wasEchoing !== isEchoing) {
                  setExternalPin(cpu, sd.echoPin, isEchoing, externalPinStates);
                  state.wasEchoing = isEchoing;
                }
              }
            }
            avrInstruction(cpu);
            cpu.tick();
          }

          capturePWMDuties(cpu);
          const simulatedDelta = ((cpu.cycles - frameStartCycle) * 1000) / CPU_CLOCK_HZ;

          if (serialBytes.length > 0 && uartConsoleRef.current) {
            let text = serialDecoder.decode(new Uint8Array(serialBytes), { stream: true });
            if (lastSerialCharWasCR && text.startsWith('\n')) text = text.slice(1);
            lastSerialCharWasCR = text.endsWith('\r');
            uartConsoleRef.current.textContent += text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            if (uartConsoleRef.current.textContent.length > 50000) {
              uartConsoleRef.current.textContent = uartConsoleRef.current.textContent.slice(-40000);
            }
            uartConsoleRef.current.scrollTop = uartConsoleRef.current.scrollHeight;
            serialBytes.length = 0;
          }

          if (uiRefs.current.hud.portb) uiRefs.current.hud.portb.innerText = cpu.data[0x25].toString(2).padStart(8, '0');

          const robot = robotRef.current;
          const isDraggingRobot = Boolean(robot && mouseConstraintRef.current?.body && robot.parts.includes(mouseConstraintRef.current.body));

          if (robot && simulatedDelta > 0) {
            let localVx = 0, localVy = 0, angularVelocity = 0;
            hardwareConfigRef.current.peripherals.forEach(peripheral => {
              if (peripheral.type === 'dc_motor') {
                const [vx, vy, torque] = processActuator(cpu, peripheral, uiRefs.current.pins, robot);
                localVx += vx; localVy += vy; angularVelocity += torque;
              } else if (peripheral.type === 'ir_led_sensor') {
                processOpticalSensor(cpu, peripheral, opticalSensorStatesRef.current, uiRefs.current.pins);
              } else if (peripheral.type === 'ultrasonic_sensor') {
                processUltrasonicSensor(cpu, peripheral, ultrasonicSensorStatesRef.current, uiRefs.current.pins);
              } else if (peripheral.type === 'grabber') {
                processEndEffector(cpu, peripheral, robot, engineRef.current, endEffectorStatesRef.current, uiRefs.current.pins);
              }
            });

            if (isDraggingRobot) {
              robotAngVelRef.current = 0;
            } else {
              if (localVx !== 0 || localVy !== 0) {
                const globalVx = localVx * Math.cos(robot.angle) - localVy * Math.sin(robot.angle);
                const globalVy = localVx * Math.sin(robot.angle) + localVy * Math.cos(robot.angle);
                Matter.Body.applyForce(robot, robot.position, { x: globalVx * 0.0005, y: globalVy * 0.0005 });
              }
              const timeScale = simulatedDelta / (1000 / 60);
              let nextAngVel = robotAngVelRef.current;
              if (angularVelocity !== 0) nextAngVel += ((angularVelocity * 0.5) - nextAngVel) * (1 - Math.pow(1 - 0.15, timeScale));
              nextAngVel *= Math.pow(Math.max(0, 1 - (robot.frictionAir ?? 0.1)), timeScale);
              if (angularVelocity === 0 && Math.abs(nextAngVel) < 1e-7) nextAngVel = 0;
              robotAngVelRef.current = nextAngVel;
              if (nextAngVel !== 0) Matter.Body.rotate(robot, nextAngVel * timeScale);
              Matter.Body.setAngularVelocity(robot, 0);
            }
          }

          if (simulatedDelta > 0) Matter.Engine.update(engine, simulatedDelta);
          requestRef.current = requestAnimationFrame(executeFrame);
        } catch (e) {
          isRunningRef.current = false;
          if (requestRef.current != null) { cancelAnimationFrame(requestRef.current); requestRef.current = null; }
          setRuntimeLogs(prev => [...prev, '> FATAL ERROR: ' + (e instanceof Error ? e.message : String(e))]);
          setSimState(false);
        }
      };
      requestRef.current = requestAnimationFrame(executeFrame);
    } catch (err) {
      setRuntimeLogs(prev => [...prev, '> CPU Initialization Error: ' + err.message]);
      setSimState(false);
    }
  };

  const flashAndExecute = async () => {
    if (isRunningRef.current) return;
    cancelPendingCompilation();
    const version = compilationVersionRef.current;
    const controller = new AbortController();
    compilationControllerRef.current = controller;
    const isCurrent = () => compilationVersionRef.current === version && compilationControllerRef.current === controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => { timedOut = true; controller.abort(); }, 30000);

    setSimState(true);
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = '';
    setRuntimeLogs(['> Compiling sketch...']);
    try {
      const response = await fetch(CROSS_COMPILER_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sketch: tabs.map(t => t.content).join('\n'), board: 'uno' }),
        signal: controller.signal,
      });
      let data = null;
      try { data = await response.json(); } catch (err) { if (controller.signal.aborted || !(err instanceof SyntaxError)) throw err; }
      if (!isCurrent()) return;
      if (controller.signal.aborted) throw new Error('Compilation request aborted.');
      if (!response.ok || typeof data?.hex !== 'string' || !data.hex.trim()) {
        const msg = data?.stderr || data?.compilerErrors || data?.message || (response.ok ? 'The compilation server returned no valid HEX program.' : `HTTP ${response.status}`);
        setRuntimeLogs(prev => [...prev, '> Compilation failed:', String(msg)]);
        setSimState(false);
        return;
      }
      clearTimeout(timeoutId);
      setRuntimeLogs(prev => [...prev, '> Compilation successful. Uploading to virtual board...']);
      initializeVirtualCPU(data.hex);
    } catch (err) {
      if (!isCurrent()) return;
      setRuntimeLogs(prev => [
        ...prev,
        '> Compilation server error: ' + (timedOut ? 'Connection timed out.' : err?.message || String(err)),
        `> Verify the build server is running at ${CROSS_COMPILER_ENDPOINT}`
      ]);
      setSimState(false);
    } finally {
      clearTimeout(timeoutId);
      if (isCurrent()) compilationControllerRef.current = null;
    }
  };

  if (!extensionsReady) {
    return <div className="h-screen w-screen bg-stone-50 dark:bg-zinc-950" />;
  }

  const uiProps = {
    isRunning,
    onUpload: flashAndExecute,
    onStop: () => stopSimulation(),
    onReset: hardResetSimulation,
    onImportProject: importProject,
    onImportWorkspaceConfig: importWorkspaceConfig,
    onExportProject: exportProject,
    onRestoreDefaults: restoreFactoryDefaults,
    tabs,
    currentTab,
    onSelectTab: setActiveTabId,
    onAddTab: addTab,
    onCloseTab: closeTab,
    onRenameTab: renameTab,
    onEditorChange: handleEditorChange,
    runtimeLogs,
    onClearLogs: () => setRuntimeLogs([]),
    runtimeLogRef,
    uartConsoleRef,
    sceneRef,
    environmentMap,
    onImportMap: handleMapImport,
    onClearMap: clearEnvironmentMap,
    hardwareConfig,
    updateBaseLink,
    updatePeripheral,
    removePeripheral,
    addPeripheral,
    sceneEntities,
    addSceneEntity,
    removeSceneEntity,
    updateSceneEntity,
    getEntityPose,
    poseInputs,
    setPoseInputs,
    onApplyPoseOverride: injectPoseOverride,
    uiRefs
  };

  const ActiveUIComponent = activeUIExtension?.Component || null;

  return (
    <>
      {ActiveUIComponent ? (
        <ExtensionBoundary
          key={activeUIExtension.id}
          extId={activeUIExtension.id}
          extName={activeUIExtension.name}
          onDiscard={discardExtensionAtRuntime}
        >
          <ActiveUIComponent {...uiProps} />
        </ExtensionBoundary>
      ) : (
        <BasicFallbackUI {...uiProps} />
      )}

      {activeOverlays.map(({ id, name, Component: OverlayComponent }) => (
        <ExtensionBoundary
          key={id}
          extId={id}
          extName={name}
          onDiscard={discardExtensionAtRuntime}
        >
          <OverlayComponent {...uiProps} />
        </ExtensionBoundary>
      ))}
    </>
  );
}

export default App;
