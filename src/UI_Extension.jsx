import React, { useState, useRef, useEffect } from 'react';
import Editor from '@monaco-editor/react';
import {
  Play, Square, RotateCcw, Download, Upload,
  RefreshCcw, ImagePlus, Trash2, X, Box, Plus,
  Cpu, Terminal, Activity, Compass, Layers, Pencil,
  FileCode2, Sliders
} from 'lucide-react';

// ==========================================
// 1. UI CONSTANTS & SHARED HELPERS
// ==========================================

const FIELD_CLS = 'bg-zinc-900/90 border border-zinc-700/80 rounded px-1.5 py-0.5 text-zinc-100 outline-none focus:border-indigo-500/80 focus:ring-1 focus:ring-indigo-500/30 transition-all';
const INPUT_CLS = `${FIELD_CLS} text-[11px] text-center font-mono`;
const SELECT_CLS = `${FIELD_CLS} text-[11px] cursor-pointer pr-1`;
const BTN_CLS = 'px-2.5 py-1 rounded-md flex items-center gap-1.5 font-medium transition-all duration-150 active:scale-[0.98]';

const PART_LABELS = {
  dc_motor: 'DC Motor',
  ultrasonic_sensor: 'Ultrasonic Sensor',
  ir_led_sensor: 'IR LED Sensor',
  grabber: 'Gripper',
  rgb_sensor: 'RGB Sensor'
};

const PART_BADGE_STYLES = {
  dc_motor: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  ultrasonic_sensor: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  ir_led_sensor: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  grabber: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  rgb_sensor: 'bg-amber-500/15 text-amber-300 border-amber-500/30'
};

const PART_OPTIONS = Object.entries(PART_LABELS).map(([value, label]) => (
  <option key={value} value={value} className="bg-zinc-900 text-zinc-100">{label}</option>
));

const pinLabel = (i) => (i === 0 ? 'D0 (RX)' : i === 1 ? 'D1 (TX)' : i >= 14 ? `A${i - 14}` : `D${i}`);

const PIN_OPTIONS = Array.from({ length: 20 }, (_, i) => (
  <option key={i} value={i} className="bg-zinc-900 text-zinc-100">{pinLabel(i)}</option>
));

const CONFIG_TABS = [
  { id: 'hardware', label: 'Hardware', icon: Cpu },
  { id: 'environment', label: 'Environment', icon: Layers },
  { id: 'odometry', label: 'Odometry', icon: Compass },
];

export const getMeasureMode = (part) => (part?.measureMode === 'object' ? 'object' : 'surface');

export const sanitizeTabFileName = (rawName, fallbackName, existingNames = new Set()) => {
  let cleaned = String(rawName ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_');
  if (!cleaned) return fallbackName;
  if (!cleaned.includes('.')) {
    cleaned = `${cleaned}.ino`;
  }
  if (!existingNames.has(cleaned)) return cleaned;

  const dotIdx = cleaned.lastIndexOf('.');
  const base = dotIdx > 0 ? cleaned.slice(0, dotIdx) : cleaned;
  const ext = dotIdx > 0 ? cleaned.slice(dotIdx) : '';
  let suffix = 1;
  let candidate = `${base}_${suffix}${ext}`;
  while (existingNames.has(candidate)) {
    suffix += 1;
    candidate = `${base}_${suffix}${ext}`;
  }
  return candidate;
};

// ==========================================
// 2. SHARED UI PRIMITIVES
// ==========================================

const Resizer = ({ vertical, onMouseDown }) => (
  <div
    onMouseDown={onMouseDown}
    className={`flex items-center justify-center shrink-0 group bg-zinc-950 transition-colors ${
      vertical ? 'w-1.5 cursor-col-resize hover:bg-indigo-500/10' : 'h-1.5 cursor-row-resize hover:bg-indigo-500/10'
    }`}
  >
    <div
      className={`bg-zinc-800/90 group-hover:bg-indigo-500 transition-colors rounded-full ${
        vertical ? 'w-[2px] h-8 group-hover:h-full' : 'h-[2px] w-8 group-hover:w-full'
      }`}
    />
  </div>
);

const NumberInput = ({ value, onChange, className = '' }) => {
  const [text, setText] = useState(String(value ?? ''));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(String(value ?? ''));
  }, [value, focused]);

  const commit = (raw, finalize) => {
    if (!finalize && (raw === '' || raw === '-' || raw.endsWith('.') || raw.endsWith('.0'))) return;
    const parsed = finalize ? parseFloat(raw) : Number(raw);
    const num = Number.isFinite(parsed) ? parsed : (finalize ? 0 : NaN);
    if (finalize) setText(String(num));
    if (Number.isFinite(num) && num !== Number(value ?? 0)) onChange(num);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={() => setFocused(true)}
      onChange={e => { setText(e.target.value); commit(e.target.value, false); }}
      onBlur={e => { setFocused(false); commit(e.target.value.trim(), true); }}
      className={`${INPUT_CLS} ${className}`}
    />
  );
};

const ColorSwatch = ({ value, onChange }) => (
  <label className="relative w-5 h-5 rounded-md overflow-hidden border border-zinc-700 hover:border-zinc-500 cursor-pointer shrink-0 shadow-inner transition-colors">
    <span className="block w-full h-full" style={{ backgroundColor: value }} />
    <input
      type="color"
      value={value}
      onChange={e => onChange(e.target.value)}
      className="sr-only"
    />
  </label>
);

const ItemCard = ({ badge, name, color, onName, onColor, onRemove, children }) => (
  <div className="p-2.5 bg-zinc-900/55 hover:bg-zinc-900/85 border border-zinc-800/80 hover:border-zinc-700/80 rounded-lg space-y-2 relative transition-all shadow-sm">
    <div className="flex items-center gap-2">
      {badge}
      <input
        type="text"
        value={name}
        onChange={e => onName(e.target.value)}
        className="bg-transparent border-b border-transparent hover:border-zinc-700 focus:border-indigo-500 text-zinc-100 font-medium text-[11px] flex-1 min-w-0 px-1 py-0.5 outline-none transition-colors"
      />
      <ColorSwatch value={color} onChange={onColor} />
      <button
        onClick={onRemove}
        title="Remove item"
        className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
      >
        <X size={12} />
      </button>
    </div>
    {children}
  </div>
);

// ==========================================
// 3. CONFIGURATION PANELS
// ==========================================

const HardwareConfig = ({ hardwareConfig, updateBaseLink, updatePeripheral, removePeripheral, addPeripheral, uiRefs }) => {
  const [selectedPeripheral, setSelectedPeripheral] = useState('dc_motor');

  const pinSelect = (p, label, key, { analog, allowAlwaysOn, value = p[key] } = {}) => (
    <label key={key} className="inline-flex items-center gap-1 text-zinc-400">
      <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{label}</span>
      <select value={value} onChange={e => updatePeripheral(p.id, key, e.target.value)} className={SELECT_CLS}>
        {allowAlwaysOn && <option value={-1} className="bg-zinc-900 text-zinc-100">Always On</option>}
        {analog && value < 14 && <option value={value} className="bg-zinc-900 text-zinc-100">{pinLabel(value)}</option>}
        {analog ? PIN_OPTIONS.slice(14) : PIN_OPTIONS}
      </select>
    </label>
  );

  const modeSelect = (p) => (
    <label key="measureMode" className="inline-flex items-center gap-1 text-zinc-400">
      <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Target</span>
      <select
        value={getMeasureMode(p)}
        onChange={e => updatePeripheral(p.id, 'measureMode', e.target.value)}
        className={SELECT_CLS}
      >
        <option value="surface" className="bg-zinc-900 text-zinc-100">Surface</option>
        <option value="object" className="bg-zinc-900 text-zinc-100">Object</option>
      </select>
    </label>
  );

  return (
    <div className="space-y-2.5 text-[11px]">
      <div className="p-2.5 bg-zinc-900/55 border border-zinc-800/80 rounded-lg flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sliders size={13} className="text-indigo-400" />
          <span className="font-semibold text-zinc-200 tracking-wide">Robot Chassis</span>
        </div>
        <div className="flex gap-2 items-center">
          <ColorSwatch value={hardwareConfig.baseLinkColor} onChange={v => updateBaseLink('baseLinkColor', v)} />
          <label className="inline-flex items-center gap-1 text-zinc-400">
            <span className="text-[10px] text-zinc-500 font-semibold">W</span>
            <NumberInput value={hardwareConfig.baseLinkW} onChange={v => updateBaseLink('baseLinkW', v)} className="w-11" />
          </label>
          <label className="inline-flex items-center gap-1 text-zinc-400">
            <span className="text-[10px] text-zinc-500 font-semibold">H</span>
            <NumberInput value={hardwareConfig.baseLinkH} onChange={v => updateBaseLink('baseLinkH', v)} className="w-11" />
          </label>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1 px-0.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
          Peripherals ({hardwareConfig.peripherals.length})
        </span>
        <div className="flex gap-1.5 items-center">
          <select
            value={selectedPeripheral}
            onChange={e => setSelectedPeripheral(e.target.value)}
            className={SELECT_CLS}
          >
            {PART_OPTIONS}
          </select>
          <button
            onClick={() => addPeripheral(selectedPeripheral)}
            className="px-2 py-0.5 rounded bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 font-medium flex items-center gap-1 transition-colors"
          >
            <Plus size={11} /> Add
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {hardwareConfig.peripherals.map(p => (
          <ItemCard
            key={p.id}
            name={p.name}
            color={p.color}
            onName={v => updatePeripheral(p.id, 'name', v)}
            onColor={v => updatePeripheral(p.id, 'color', v)}
            onRemove={() => removePeripheral(p.id)}
            badge={
              <div className="flex items-center gap-1.5 shrink-0">
                {p.type !== 'rgb_sensor' && (
                  <span
                    ref={el => { if (el) uiRefs.current.pins[p.id] = el; else delete uiRefs.current.pins[p.id]; }}
                    className="text-zinc-600 text-[10px] leading-none transition-colors duration-75"
                  >
                    ●
                  </span>
                )}
                <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${PART_BADGE_STYLES[p.type] || 'bg-zinc-800 text-zinc-300 border-zinc-700'}`}>
                  {PART_LABELS[p.type]}
                </span>
              </div>
            }
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-1 border-t border-zinc-800/60">
              {p.type === 'dc_motor' && [pinSelect(p, 'PWM', 'pin'), pinSelect(p, 'DIR', 'directionPin')]}
              {p.type === 'ir_led_sensor' && [
                modeSelect(p),
                pinSelect(p, 'LED', 'ledPin', { allowAlwaysOn: true, value: p.ledPin ?? (p.pin < 14 ? p.pin : -1) }),
                pinSelect(p, 'Pin', 'pin'),
              ]}
              {p.type === 'grabber' && pinSelect(p, 'Pin', 'pin')}
              {p.type === 'ultrasonic_sensor' && (
                <>
                  {pinSelect(p, 'Trig', 'triggerPin')}
                  {pinSelect(p, 'Echo', 'echoPin')}
                  <label className="inline-flex items-center gap-1 text-zinc-400">
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Range</span>
                    <NumberInput value={p.range ?? 400} onChange={v => updatePeripheral(p.id, 'range', v)} className="w-12" />
                  </label>
                </>
              )}
              {p.type === 'rgb_sensor' && [
                modeSelect(p),
                ...[['R', 'pinR'], ['G', 'pinG'], ['B', 'pinB']].map(([l, k]) => pinSelect(p, l, k, { analog: true }))
              ]}
              <div className="flex items-center gap-2 ml-auto">
                {[['X', 'offsetX'], ['Y', 'offsetY'], ['°', 'angle']].map(([label, key]) => (
                  <label key={key} className="inline-flex items-center gap-1 text-zinc-400">
                    <span className="text-[10px] text-zinc-500 font-semibold">{label}</span>
                    <NumberInput value={p[key]} onChange={v => updatePeripheral(p.id, key, v)} className="w-11" />
                  </label>
                ))}
              </div>
            </div>
          </ItemCard>
        ))}
      </div>
    </div>
  );
};

const EnvironmentConfig = ({ sceneEntities, addSceneEntity, removeSceneEntity, updateSceneEntity, getEntityPose, uiRefs }) => {
  const commitScenePoseField = (inputEl, entity, key) => {
    const raw = inputEl.value.trim();
    const initialVal = inputEl.dataset.focusVal;
    delete inputEl.dataset.focusVal;
    if (initialVal !== undefined && raw === initialVal.trim()) return;
    const num = raw === '' ? NaN : Number(raw);
    if (Number.isFinite(num)) {
      updateSceneEntity(entity.id, key, num);
      inputEl.value = key === 'angle' ? ((((num % 360) + 360) % 360)).toFixed(2) : String(Math.round(num));
    } else {
      const p = getEntityPose(entity);
      inputEl.value = key === 'angle' ? p.angleDeg.toFixed(2) : String(Math.round(p[key]));
    }
  };

  return (
    <div className="space-y-2.5 text-[11px]">
      <div className="flex justify-between items-center px-0.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
          Scene Rigid Bodies ({sceneEntities.length})
        </span>
        <button
          onClick={addSceneEntity}
          className="px-2.5 py-1 rounded bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border border-purple-500/30 font-medium flex items-center gap-1.5 transition-colors"
        >
          <Box size={11} /> Add Object
        </button>
      </div>

      {sceneEntities.length === 0 ? (
        <div className="py-8 text-center border border-dashed border-zinc-800 rounded-lg text-zinc-500">
          No rigid bodies in the arena. Click <span className="text-purple-300 font-medium">Add Object</span> to spawn blocks or walls.
        </div>
      ) : (
        <div className="space-y-2">
          {sceneEntities.map(e => {
            const pose = getEntityPose(e);
            return (
              <ItemCard
                key={e.id}
                name={e.name}
                color={e.color}
                onName={v => updateSceneEntity(e.id, 'name', v)}
                onColor={v => updateSceneEntity(e.id, 'color', v)}
                onRemove={() => removeSceneEntity(e.id)}
                badge={
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${e.isStatic ? 'bg-zinc-800 text-zinc-300 border-zinc-700' : 'bg-purple-500/15 text-purple-300 border-purple-500/30'}`}>
                    {e.isStatic ? 'STATIC' : 'DYNAMIC'}
                  </span>
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-800/60">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="inline-flex items-center gap-1 text-zinc-400">
                      <span className="text-[10px] text-zinc-500 font-semibold">W</span>
                      <NumberInput value={e.w} onChange={v => updateSceneEntity(e.id, 'w', v)} className="w-10" />
                    </label>
                    <label className="inline-flex items-center gap-1 text-zinc-400">
                      <span className="text-[10px] text-zinc-500 font-semibold">H</span>
                      <NumberInput value={e.h} onChange={v => updateSceneEntity(e.id, 'h', v)} className="w-10" />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={e.isStatic}
                        onChange={ev => updateSceneEntity(e.id, 'isStatic', ev.target.checked)}
                        className="accent-indigo-500 rounded cursor-pointer"
                      />
                      Static
                    </label>
                    <label className={`inline-flex items-center gap-1.5 select-none ${e.isStatic ? 'text-zinc-600 cursor-not-allowed' : 'text-zinc-300 cursor-pointer'}`}>
                      <input
                        type="checkbox"
                        disabled={e.isStatic}
                        checked={!e.isStatic && e.isGraspable}
                        onChange={ev => updateSceneEntity(e.id, 'isGraspable', ev.target.checked)}
                        className="accent-indigo-500 rounded cursor-pointer"
                      />
                      Graspable
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    {[['X', 'x', 'x', Math.round(pose.x)], ['Y', 'y', 'y', Math.round(pose.y)], ['°', 'ang', 'angle', pose.angleDeg.toFixed(2)]].map(
                      ([label, prefix, key, val]) => (
                        <label key={key} className="inline-flex items-center gap-1 text-zinc-400">
                          <span className="text-[10px] text-zinc-500 font-semibold">{label}</span>
                          <input
                            ref={el => { if (el) uiRefs.current.arena[`${prefix}-${e.id}`] = el; else delete uiRefs.current.arena[`${prefix}-${e.id}`]; }}
                            type="text"
                            inputMode="decimal"
                            defaultValue={val}
                            onFocus={ev => { ev.target.dataset.focusVal = ev.target.value; }}
                            onBlur={ev => commitScenePoseField(ev.target, e, key)}
                            onKeyDown={ev => { if (ev.key === 'Enter') { delete ev.currentTarget.dataset.focusVal; ev.currentTarget.blur(); } }}
                            className={`${INPUT_CLS} w-12`}
                          />
                        </label>
                      )
                    )}
                  </div>
                </div>
              </ItemCard>
            );
          })}
        </div>
      )}
    </div>
  );
};

const OdometryConfig = ({ poseInputs, setPoseInputs, onApplyPoseOverride, uiRefs }) => (
  <div className="space-y-3 text-[11px]">
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
      {[
        ['PORTB', 'portb', '00000000', ''],
        ['POS X', 'x', '0', ' px'],
        ['POS Y', 'y', '0', ' px'],
        ['YAW', 'yaw', '0.00', '°']
      ].map(([label, key, initial, suffix]) => (
        <div key={key} className="p-2 rounded-lg bg-zinc-900/60 border border-zinc-800/80">
          <div className="text-[9px] font-sans font-bold uppercase tracking-wider text-zinc-500 mb-0.5">{label}</div>
          <div className="text-zinc-100 font-semibold truncate">
            <span ref={el => { if (el) uiRefs.current.hud[key] = el; else delete uiRefs.current.hud[key]; }}>{initial}</span>
            <span className="text-zinc-500 font-normal">{suffix}</span>
          </div>
        </div>
      ))}
    </div>

    <div className="p-2.5 rounded-lg bg-zinc-900/55 border border-zinc-800/80 space-y-2">
      <div className="font-semibold text-zinc-300 flex items-center gap-1.5">
        <Compass size={12} className="text-indigo-400" /> Position Override
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[['X (px)', 'x'], ['Y (px)', 'y'], ['Yaw (°)', 'yaw']].map(([label, key]) => (
          <label key={key} className="space-y-1 block">
            <span className="text-[10px] text-zinc-400 font-medium block">{label}</span>
            <input
              type="text"
              inputMode="decimal"
              value={poseInputs[key]}
              onChange={e => setPoseInputs(prev => ({ ...prev, [key]: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter') onApplyPoseOverride(); }}
              className={`${INPUT_CLS} w-full py-1`}
            />
          </label>
        ))}
      </div>
      <button
        onClick={onApplyPoseOverride}
        className="w-full py-1.5 bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 rounded-md font-medium transition-colors"
      >
        Apply Pose Override
      </button>
    </div>
  </div>
);

// ==========================================
// 4. WORKSPACE SECTIONS
// ==========================================

const TopToolbar = ({
  isRunning,
  onUpload,
  onStop,
  onReset,
  onImportProject,
  onImportWorkspaceConfig,
  onExportProject,
  onRestoreDefaults
}) => (
  <header className="h-10 bg-zinc-950/95 border-b border-zinc-800/80 flex items-center px-3 gap-2 shrink-0 text-[11px] shadow-sm">
    <div className="flex items-center gap-2 pr-2 border-r border-zinc-800">
      <div className="w-6 h-6 rounded-md bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-sm shadow-indigo-500/20">
        <Cpu size={13} className="text-white" />
      </div>
      <span className="font-bold tracking-tight text-zinc-100 text-xs hidden sm:inline">AVR Studio Sim</span>
      <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${isRunning ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-zinc-900 text-zinc-400 border-zinc-800'}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${isRunning ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
        {isRunning ? 'Running' : 'Idle'}
      </span>
    </div>

    <div className="flex items-center gap-1.5">
      <button
        onClick={onUpload}
        disabled={isRunning}
        className={`${BTN_CLS} ${isRunning ? 'bg-zinc-900 text-zinc-600 border border-zinc-800 cursor-not-allowed' : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm shadow-emerald-600/20'}`}
      >
        <Play size={11} fill="currentColor" /> Upload
      </button>
      <button
        onClick={onStop}
        className={`${BTN_CLS} bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 hover:border-zinc-700`}
      >
        <Square size={10} fill="currentColor" className="text-amber-400" /> Stop
      </button>
      <button
        onClick={onReset}
        className={`${BTN_CLS} bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 hover:border-zinc-700`}
      >
        <RotateCcw size={11} className="text-sky-400" /> Reset
      </button>
    </div>

    <div className="flex-1" />

    <div className="flex items-center gap-1.5">
      <label className={`cursor-pointer ${BTN_CLS} bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 hover:border-zinc-700`}>
        <Upload size={11} className="text-indigo-400" /> Import
        <input
          type="file"
          accept=".json,.zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files[0];
            if (!file) return;
            if (file.name.toLowerCase().endsWith('.zip')) {
              onImportProject(e);
            } else {
              onImportWorkspaceConfig(e);
            }
          }}
        />
      </label>
      <button
        onClick={onExportProject}
        className={`${BTN_CLS} bg-zinc-900/80 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 hover:border-zinc-700`}
      >
        <Download size={11} className="text-indigo-400" /> Export
      </button>
      <button
        onClick={onRestoreDefaults}
        className={`${BTN_CLS} bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/25`}
      >
        <RefreshCcw size={11} /> Defaults
      </button>
    </div>
  </header>
);

const EditorPane = ({
  heightPercent,
  tabs,
  currentTab,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onRenameTab,
  onEditorChange
}) => {
  const [renamingTabId, setRenamingTabId] = useState(null);
  const [renamingValue, setRenamingValue] = useState('');
  const renameInputRef = useRef(null);
  const skipBlurCommitRef = useRef(false);

  useEffect(() => {
    if (renamingTabId && !tabs.some(t => t.id === renamingTabId)) {
      setRenamingTabId(null);
      setRenamingValue('');
    }
  }, [tabs, renamingTabId]);

  useEffect(() => {
    if (renamingTabId && renameInputRef.current) {
      renameInputRef.current.focus();
      const dotIdx = renamingValue.lastIndexOf('.');
      if (dotIdx > 0) {
        renameInputRef.current.setSelectionRange(0, dotIdx);
      } else {
        renameInputRef.current.select();
      }
    }
  }, [renamingTabId]);

  const startRename = (tab, e) => {
    if (e) e.stopPropagation();
    skipBlurCommitRef.current = false;
    onSelectTab(tab.id);
    setRenamingTabId(tab.id);
    setRenamingValue(tab.name);
  };

  const commitRename = (tabId, rawValue) => {
    onRenameTab(tabId, rawValue);
    setRenamingTabId(null);
    setRenamingValue('');
  };

  const cancelRename = () => {
    setRenamingTabId(null);
    setRenamingValue('');
  };

  return (
    <div style={{ height: `${heightPercent}%` }} className="flex flex-col overflow-hidden bg-[#1e1e1e]">
      <div className="flex items-center bg-zinc-900/95 border-b border-zinc-800/80 text-[11px] shrink-0 overflow-x-auto no-scrollbar">
        {tabs.map(tab => {
          const isActive = tab.id === currentTab.id;
          const isRenaming = renamingTabId === tab.id;
          return (
            <div
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              onDoubleClick={(e) => startRename(tab, e)}
              title="Double-click to rename tab"
              className={`group relative flex items-center gap-1.5 px-3 py-1.5 cursor-pointer border-r border-zinc-800/80 select-none transition-colors shrink-0 ${
                isActive
                  ? 'bg-[#1e1e1e] text-zinc-100 font-medium'
                  : 'bg-zinc-900/60 text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
              }`}
            >
              {isActive && <span className="absolute top-0 left-0 right-0 h-[2px] bg-indigo-500" />}
              <FileCode2 size={12} className={isActive ? 'text-indigo-400 shrink-0' : 'text-zinc-500 shrink-0'} />

              {isRenaming ? (
                <input
                  ref={renameInputRef}
                  type="text"
                  value={renamingValue}
                  onClick={e => e.stopPropagation()}
                  onDoubleClick={e => e.stopPropagation()}
                  onChange={e => setRenamingValue(e.target.value)}
                  onBlur={() => {
                    if (skipBlurCommitRef.current) {
                      skipBlurCommitRef.current = false;
                      return;
                    }
                    commitRename(tab.id, renamingValue);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      skipBlurCommitRef.current = true;
                      commitRename(tab.id, renamingValue);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      skipBlurCommitRef.current = true;
                      cancelRename();
                    }
                  }}
                  className="bg-zinc-950 text-zinc-100 border border-indigo-500 rounded px-1 py-0 text-[11px] w-28 outline-none font-mono"
                />
              ) : (
                <span className="truncate max-w-[140px]">{tab.name}</span>
              )}

              {!isRenaming && (
                <div className="flex items-center gap-0.5 ml-0.5">
                  <button
                    onClick={(e) => startRename(tab, e)}
                    title="Rename file"
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-700/60 transition-opacity"
                  >
                    <Pencil size={10} />
                  </button>
                  {tabs.length > 1 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); onCloseTab(tab.id); }}
                      title="Close tab"
                      className="opacity-60 group-hover:opacity-100 p-0.5 rounded text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 transition-all"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        <button
          onClick={onAddTab}
          title="New sketch tab"
          className="px-2.5 py-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition-colors shrink-0"
        >
          <Plus size={13} />
        </button>
      </div>

      <div className="flex-1 min-h-0">
        <Editor
          height="100%"
          defaultLanguage="cpp"
          path={currentTab.id}
          theme="vs-dark"
          value={currentTab.content}
          onChange={onEditorChange}
          options={{
            minimap: { enabled: false },
            fontSize: 12.5,
            lineNumbers: 'on',
            padding: { top: 10, bottom: 10 },
            scrollBeyondLastLine: false,
            renderLineHighlight: 'all',
            smoothScrolling: true,
          }}
        />
      </div>
    </div>
  );
};

const ConsolePane = ({ runtimeLogs, onClearLogs, runtimeLogRef, uartConsoleRef }) => (
  <div className="flex-1 flex overflow-hidden bg-zinc-950 text-[11px] font-mono">
    <div className="w-1/2 flex flex-col border-r border-zinc-800/80">
      <div className="h-7 px-2.5 bg-zinc-900/80 border-b border-zinc-800/80 font-sans font-semibold text-zinc-300 flex items-center justify-between shrink-0">
        <span className="flex items-center gap-1.5">
          <Terminal size={12} className="text-indigo-400" /> Output
        </span>
        <button
          onClick={onClearLogs}
          className="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors font-normal"
        >
          Clear
        </button>
      </div>
      <div ref={runtimeLogRef} className="flex-1 p-2 overflow-y-auto space-y-0.5 text-zinc-300 leading-relaxed">
        {runtimeLogs.map((log, i) => (
          <div
            key={i}
            className={
              log.includes('Error') || log.includes('failed') || log.includes('FATAL')
                ? 'text-rose-400'
                : log.includes('Warning')
                ? 'text-amber-400'
                : log.includes('successful')
                ? 'text-emerald-400'
                : 'text-zinc-300'
            }
          >
            {log}
          </div>
        ))}
      </div>
    </div>

    <div className="w-1/2 flex flex-col">
      <div className="h-7 px-2.5 bg-zinc-900/80 border-b border-zinc-800/80 font-sans font-semibold text-zinc-300 flex items-center justify-between shrink-0">
        <span className="flex items-center gap-1.5">
          <Activity size={12} className="text-emerald-400" /> Serial Monitor
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-400 font-mono font-normal">115200</span>
        </span>
        <button
          onClick={() => { if (uartConsoleRef.current) uartConsoleRef.current.textContent = ''; }}
          className="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors font-normal"
        >
          Clear
        </button>
      </div>
      <div ref={uartConsoleRef} className="flex-1 p-2 overflow-y-auto whitespace-pre-wrap text-emerald-300/90 leading-relaxed" />
    </div>
  </div>
);

const ViewportPane = ({ heightPercent, sceneRef, environmentMap, onImportMap, onClearMap }) => (
  <div style={{ height: `${heightPercent}%` }} className="flex flex-col overflow-hidden bg-zinc-900/40">
    <div className="h-8 flex items-center justify-between px-3 bg-zinc-900/95 border-b border-zinc-800/80 text-[11px] shrink-0">
      <span className="font-semibold text-zinc-200 flex items-center gap-1.5">
        <Compass size={13} className="text-sky-400" /> Simulation Viewport
      </span>
      <div className="flex items-center gap-2">
        {environmentMap && (
          <button
            onClick={onClearMap}
            className="px-2 py-0.5 rounded bg-zinc-800/80 hover:bg-rose-500/15 text-zinc-300 hover:text-rose-400 border border-zinc-700/70 hover:border-rose-500/30 flex items-center gap-1 transition-colors"
          >
            <Trash2 size={11} /> Clear Map
          </button>
        )}
        <label className="px-2 py-0.5 rounded bg-zinc-800/80 hover:bg-zinc-800 text-zinc-200 border border-zinc-700/70 hover:border-zinc-600 flex items-center gap-1.5 cursor-pointer transition-colors">
          <ImagePlus size={11} className="text-indigo-400" /> Import Map
          <input type="file" accept="image/*" className="hidden" onChange={onImportMap} />
        </label>
      </div>
    </div>

    <div
      ref={sceneRef}
      className="flex-1 relative overflow-hidden min-h-0 bg-zinc-100"
      style={{
        backgroundImage: environmentMap
          ? `url(${environmentMap})`
          : 'radial-gradient(circle, #cbd5e1 1px, transparent 1px)',
        backgroundSize: environmentMap ? 'auto' : '24px 24px',
        backgroundPosition: 'center',
        backgroundRepeat: environmentMap ? 'no-repeat' : 'repeat'
      }}
    />
  </div>
);

// ==========================================
// 5. MAIN WORKSPACE UI LAYOUT
// ==========================================

function UI_Extension({
  isRunning,
  onUpload,
  onStop,
  onReset,
  onImportProject,
  onImportWorkspaceConfig,
  onExportProject,
  onRestoreDefaults,
  tabs,
  currentTab,
  onSelectTab,
  onAddTab,
  onCloseTab,
  onRenameTab,
  onEditorChange,
  runtimeLogs,
  onClearLogs,
  runtimeLogRef,
  uartConsoleRef,
  sceneRef,
  environmentMap,
  onImportMap,
  onClearMap,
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
  onApplyPoseOverride,
  uiRefs
}) {
  const [activeTab, setActiveTab] = useState('hardware');
  const [leftWidth, setLeftWidth] = useState(50);
  const [editorHeight, setEditorHeight] = useState(65);
  const [canvasHeight, setCanvasHeight] = useState(62);
  const [dragCursor, setDragCursor] = useState(null);
  const dragCleanupRef = useRef(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.(true);
    };
  }, []);

  const handleDrag = (e, setter, vertical) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    const rect = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!rect || (vertical ? !rect.width : !rect.height)) return;
    setDragCursor(vertical ? 'col-resize' : 'row-resize');
    const onMouseMove = (ev) => {
      const percent = vertical
        ? ((ev.clientX - rect.left) / rect.width) * 100
        : ((ev.clientY - rect.top) / rect.height) * 100;
      setter(Math.max(15, Math.min(85, percent)));
    };
    const cleanup = (isUnmount = false) => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      if (!isUnmount) setDragCursor(null);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };
    const onMouseUp = () => cleanup(false);
    dragCleanupRef.current = cleanup;
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  return (
    <div className={`dark flex flex-col h-screen w-screen bg-zinc-950 text-zinc-100 font-sans antialiased overflow-hidden ${dragCursor ? 'select-none' : ''}`}>
      {dragCursor && <div className="fixed inset-0 z-[9999]" style={{ cursor: dragCursor }} />}

      <TopToolbar
        isRunning={isRunning}
        onUpload={onUpload}
        onStop={onStop}
        onReset={onReset}
        onImportProject={onImportProject}
        onImportWorkspaceConfig={onImportWorkspaceConfig}
        onExportProject={onExportProject}
        onRestoreDefaults={onRestoreDefaults}
      />

      <main className="flex-1 flex overflow-hidden bg-zinc-950">
        {/* Left Column: Code Editor + Consoles */}
        <div style={{ width: `${leftWidth}%` }} className="flex flex-col overflow-hidden">
          <EditorPane
            heightPercent={editorHeight}
            tabs={tabs}
            currentTab={currentTab}
            onSelectTab={onSelectTab}
            onAddTab={onAddTab}
            onCloseTab={onCloseTab}
            onRenameTab={onRenameTab}
            onEditorChange={onEditorChange}
          />
          <Resizer onMouseDown={(e) => handleDrag(e, setEditorHeight, false)} />
          <ConsolePane
            runtimeLogs={runtimeLogs}
            onClearLogs={onClearLogs}
            runtimeLogRef={runtimeLogRef}
            uartConsoleRef={uartConsoleRef}
          />
        </div>

        <Resizer vertical onMouseDown={(e) => handleDrag(e, setLeftWidth, true)} />

        {/* Right Column: Viewport + Configuration Tabs */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <ViewportPane
            heightPercent={canvasHeight}
            sceneRef={sceneRef}
            environmentMap={environmentMap}
            onImportMap={onImportMap}
            onClearMap={onClearMap}
          />

          <Resizer onMouseDown={(e) => handleDrag(e, setCanvasHeight, false)} />

          <div className="flex-1 flex flex-col overflow-hidden bg-zinc-950">
            <div className="flex items-center px-2 pt-1.5 gap-1 bg-zinc-900/80 border-b border-zinc-800/80 text-[11px] shrink-0">
              {CONFIG_TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    onClick={() => setActiveTab(id)}
                    className={`px-3 py-1.5 rounded-t-md flex items-center gap-1.5 font-medium border-t border-x transition-colors ${
                      active
                        ? 'bg-zinc-950 text-indigo-300 border-zinc-800/90 -mb-px pb-[7px]'
                        : 'bg-transparent text-zinc-400 hover:text-zinc-200 border-transparent'
                    }`}
                  >
                    <Icon size={12} className={active ? 'text-indigo-400' : 'text-zinc-500'} />
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {activeTab === 'hardware' && (
                <HardwareConfig
                  hardwareConfig={hardwareConfig}
                  updateBaseLink={updateBaseLink}
                  updatePeripheral={updatePeripheral}
                  removePeripheral={removePeripheral}
                  addPeripheral={addPeripheral}
                  uiRefs={uiRefs}
                />
              )}
              {activeTab === 'environment' && (
                <EnvironmentConfig
                  sceneEntities={sceneEntities}
                  addSceneEntity={addSceneEntity}
                  removeSceneEntity={removeSceneEntity}
                  updateSceneEntity={updateSceneEntity}
                  getEntityPose={getEntityPose}
                  uiRefs={uiRefs}
                />
              )}
              {activeTab === 'odometry' && (
                <OdometryConfig
                  poseInputs={poseInputs}
                  setPoseInputs={setPoseInputs}
                  onApplyPoseOverride={onApplyPoseOverride}
                  uiRefs={uiRefs}
                />
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default UI_Extension;
