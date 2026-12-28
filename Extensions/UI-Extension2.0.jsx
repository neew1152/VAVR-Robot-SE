import React, { useState, useRef, useEffect, useMemo } from 'react';
import Editor from '@monaco-editor/react';
import {
  Play, Square, RotateCcw, Download, Upload,
  RefreshCcw, ImagePlus, Trash2, X, Box, Plus,
  Cpu, Terminal, Activity, Compass, Layers, Pencil,
  FileCode2, Sliders, Maximize2, Minimize2, Copy, Check,
  Grid, Sun, Moon, Zap, Crosshair, Gauge, Radio, Eye, Palette
} from 'lucide-react';

const CUSTOM_STYLES = `
  .avr-root {
    background:
      radial-gradient(ellipse 80% 45% at 18% -12%, rgba(99,102,241,.14), transparent 60%),
      radial-gradient(ellipse 65% 42% at 86% -10%, rgba(34,211,238,.11), transparent 55%),
      #05080f;
  }
  .avr-header {
    background: linear-gradient(180deg, rgba(13,19,34,.97), rgba(8,12,22,.97));
    border-bottom: 1px solid rgba(148,163,184,.14);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.035), 0 8px 28px rgba(0,0,0,.45);
  }
  .avr-card {
    background: linear-gradient(180deg, rgba(17,25,43,.86), rgba(11,16,29,.94));
    border: 1px solid rgba(148,163,184,.13);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.045), 0 4px 16px rgba(0,0,0,.25);
  }
  .avr-card:hover { border-color: rgba(148,163,184,.28); }
  .avr-card-highlight {
    border-color: rgba(34,211,238,.62) !important;
    box-shadow: inset 0 1px 0 rgba(34,211,238,.18), 0 0 0 1px rgba(34,211,238,.24), 0 8px 24px rgba(0,0,0,.38) !important;
  }
  .avr-field {
    background: rgba(5,8,15,.82);
    border: 1px solid rgba(148,163,184,.18);
    box-shadow: inset 0 1px 2px rgba(0,0,0,.45);
    color: #e2e8f0;
    transition: border-color .14s ease, box-shadow .14s ease;
  }
  .avr-field:hover { border-color: rgba(148,163,184,.34); }
  .avr-field:focus {
    outline: none;
    border-color: rgba(34,211,238,.78);
    box-shadow: 0 0 0 2px rgba(34,211,238,.18), inset 0 1px 2px rgba(0,0,0,.5);
  }
  .avr-scroll { scrollbar-width: thin; scrollbar-color: rgba(100,116,139,.35) transparent; }
  .avr-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
  .avr-scroll::-webkit-scrollbar-thumb { background: rgba(100,116,139,.35); border-radius: 99px; }
  .avr-scroll::-webkit-scrollbar-thumb:hover { background: rgba(34,211,238,.58); }
  .avr-no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  .avr-no-scrollbar::-webkit-scrollbar { display: none; }
  .avr-btn-upload {
    position: relative; overflow: hidden;
    background: linear-gradient(135deg, #10b981, #059669 52%, #0891b2);
    box-shadow: 0 0 18px rgba(16,185,129,.35), inset 0 1px 0 rgba(255,255,255,.28);
  }
  .avr-btn-upload:hover { filter: brightness(1.08); box-shadow: 0 0 24px rgba(16,185,129,.52), inset 0 1px 0 rgba(255,255,255,.38); }
  .avr-btn-upload::after {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(110deg, transparent 25%, rgba(255,255,255,.24) 50%, transparent 75%);
    transform: translateX(-120%); transition: transform .65s ease;
  }
  .avr-btn-upload:hover::after { transform: translateX(120%); }
  .avr-grid-light {
    background: #f1f5f9;
    background-image: linear-gradient(to right,rgba(148,163,184,.16) 1px,transparent 1px), linear-gradient(to bottom,rgba(148,163,184,.16) 1px,transparent 1px), radial-gradient(circle,rgba(100,116,139,.45) 1.1px,transparent 1.1px);
    background-size: 96px 96px, 96px 96px, 24px 24px; background-position: center;
  }
  .avr-grid-blueprint {
    background: #0b2340;
    background-image: linear-gradient(to right,rgba(125,211,252,.2) 1px,transparent 1px), linear-gradient(to bottom,rgba(125,211,252,.2) 1px,transparent 1px), linear-gradient(to right,rgba(125,211,252,.08) 1px,transparent 1px), linear-gradient(to bottom,rgba(125,211,252,.08) 1px,transparent 1px);
    background-size: 96px 96px, 96px 96px, 24px 24px, 24px 24px; background-position: center;
  }
  .avr-grid-dark {
    background: #0c1220;
    background-image: linear-gradient(to right,rgba(34,211,238,.11) 1px,transparent 1px), linear-gradient(to bottom,rgba(34,211,238,.11) 1px,transparent 1px), radial-gradient(circle,rgba(148,163,184,.28) 1px,transparent 1px);
    background-size: 96px 96px, 96px 96px, 24px 24px; background-position: center;
  }
  .avr-blueprint-panel {
    background: #061325;
    background-image: linear-gradient(to right,rgba(56,189,248,.08) 1px,transparent 1px), linear-gradient(to bottom,rgba(56,189,248,.08) 1px,transparent 1px);
    background-size: 16px 16px;
  }
  .avr-uart {
    background: repeating-linear-gradient(to bottom,rgba(16,185,129,.025) 0 1px,transparent 1px 3px), #060a12;
  }
  .avr-uart:empty::before { content: "// awaiting 115200 baud serial stream..."; color: rgba(52,211,153,.36); font-style: italic; }
  .avr-pin-led { text-shadow: 0 0 8px currentColor, 0 0 14px currentColor; }
  .avr-bit-led {
    width: 100%; height: 10px; border-radius: 3px;
    background: rgba(15,23,42,.95); border: 1px solid rgba(100,116,139,.28);
    box-shadow: inset 0 1px 2px rgba(0,0,0,.7); transition: all 90ms ease;
  }
  .avr-bit-led[data-on="1"] {
    background: linear-gradient(180deg, #67e8f9, #06b6d4);
    border-color: rgba(165,243,252,.88);
    box-shadow: 0 0 10px rgba(34,211,238,.78), 0 0 20px rgba(34,211,238,.32), inset 0 1px 0 rgba(255,255,255,.75);
  }
  .avr-bit-label[data-on="1"] { color: #67e8f9; }
  @keyframes avr-live-border {
    0%, 100% { box-shadow: inset 0 0 0 1px rgba(16,185,129,.45), 0 0 18px rgba(16,185,129,.14); }
    50% { box-shadow: inset 0 0 0 1px rgba(34,211,238,.65), 0 0 26px rgba(34,211,238,.22); }
  }
  .avr-viewport-live { animation: avr-live-border 2.4s ease-in-out infinite; }
  @keyframes avr-ping-slow { 0% { transform: scale(.95); opacity: .85; } 70%, 100% { transform: scale(2.15); opacity: 0; } }
  .avr-ping { animation: avr-ping-slow 1.6s cubic-bezier(0,0,.2,1) infinite; }
  .avr-tabular { font-variant-numeric: tabular-nums; }
  .avr-resizer-rail { background: rgba(148,163,184,.2); }
  .avr-resizer-v:hover .avr-resizer-rail, .avr-resizer-v:active .avr-resizer-rail { background: linear-gradient(180deg,#6366f1,#22d3ee,#6366f1); box-shadow: 0 0 10px rgba(34,211,238,.65); }
  .avr-resizer-h:hover .avr-resizer-rail, .avr-resizer-h:active .avr-resizer-rail { background: linear-gradient(90deg,#6366f1,#22d3ee,#6366f1); box-shadow: 0 0 10px rgba(34,211,238,.65); }
`;

const INPUT_CLS = 'avr-field rounded-md px-1.5 py-0.5 text-[11px] text-center font-mono avr-tabular';
const BTN_CLS = 'px-2.5 py-1 rounded-md flex items-center gap-1.5 font-medium transition-all duration-150 active:scale-[0.97] whitespace-nowrap';
const CHIP_CLS = 'inline-flex items-center gap-1 bg-[#070b14]/75 border border-slate-800/90 rounded-md px-1.5 py-0.5';

const PART_LABELS = { dc_motor: 'DC Motor', ultrasonic_sensor: 'Ultrasonic', ir_led_sensor: 'IR Sensor', grabber: 'Gripper', rgb_sensor: 'RGB Sensor' };
const PART_META = {
  dc_motor: { color: '#38bdf8', rail: 'bg-sky-400', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/35', icon: Gauge },
  ultrasonic_sensor: { color: '#fb7185', rail: 'bg-rose-400', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/35', icon: Radio },
  ir_led_sensor: { color: '#c084fc', rail: 'bg-purple-400', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/35', icon: Eye },
  grabber: { color: '#22d3ee', rail: 'bg-cyan-400', badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35', icon: Crosshair },
  rgb_sensor: { color: '#fbbf24', rail: 'bg-amber-400', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35', icon: Palette }
};

const PART_OPTIONS = Object.entries(PART_LABELS).map(([v, l]) => <option key={v} value={v} className="bg-[#0b101b] text-slate-100">{l}</option>);
const pinLabel = (i) => (i === 0 ? 'D0 (RX)' : i === 1 ? 'D1 (TX)' : i >= 14 ? `A${i - 14}` : `D${i}`);
const PIN_OPTIONS = Array.from({ length: 20 }, (_, i) => <option key={i} value={i} className="bg-[#0b101b] text-slate-100">{pinLabel(i)}</option>);
const CONFIG_TABS = [
  { id: 'hardware', label: 'Hardware', icon: Cpu },
  { id: 'environment', label: 'Environment', icon: Layers },
  { id: 'odometry', label: 'Odometry', icon: Compass },
];

const getMeasureMode = (part) => (part?.measureMode === 'object' ? 'object' : 'surface');
const getFileAccent = (name = '') => {
  const n = name.toLowerCase();
  if (n.endsWith('.ino')) return 'text-emerald-400';
  if (n.endsWith('.h') || n.endsWith('.hpp')) return 'text-violet-400';
  if (n.endsWith('.c') || n.endsWith('.cpp') || n.endsWith('.cc')) return 'text-cyan-400';
  return 'text-slate-400';
};
const formatDuration = (ms) => {
  const s = Math.max(0, ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s * 10) % 10)}`;
};

const defineAvrTheme = (monaco) => {
  try {
    monaco.editor.defineTheme('avr-obsidian', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '52637a', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'c084fc', fontStyle: 'bold' },
        { token: 'type', foreground: '22d3ee' },
        { token: 'string', foreground: '34d399' },
        { token: 'number', foreground: 'fbbf24' },
        { token: 'preproc', foreground: 'f472b6' },
      ],
      colors: {
        'editor.background': '#080c14', 'editor.foreground': '#e2e8f0',
        'editor.lineHighlightBackground': '#111a2c88', 'editor.lineHighlightBorder': '#1e293b66',
        'editor.selectionBackground': '#22d3ee2e', 'editorCursor.foreground': '#22d3ee',
        'editorLineNumber.foreground': '#3f4f66', 'editorLineNumber.activeForeground': '#38bdf8',
        'editorGutter.background': '#080c14', 'editorIndentGuide.background': '#1e293b88',
        'editorIndentGuide.activeBackground': '#38bdf866', 'editorBracketMatch.background': '#22d3ee26',
        'editorBracketMatch.border': '#22d3ee88', 'editorWidget.background': '#0d1322',
      }
    });
  } catch { /* fallback to vs-dark */ }
};

const AvrCoreLogo = ({ isRunning }) => (
  <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
    {isRunning && <span className="absolute inset-0 rounded-lg bg-emerald-500/25 blur-md animate-pulse" />}
    <svg viewBox="0 0 32 32" className="w-7 h-7 relative">
      <defs>
        <linearGradient id="avrLogoGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isRunning ? '#10b981' : '#6366f1'} />
          <stop offset="100%" stopColor={isRunning ? '#22d3ee' : '#06b6d4'} />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="26" height="26" rx="7" fill="url(#avrLogoGrad)" fillOpacity=".18" stroke="url(#avrLogoGrad)" strokeWidth="1.5" />
      <rect x="9" y="9" width="14" height="14" rx="2.5" fill="#070b14" stroke="url(#avrLogoGrad)" strokeWidth="1.3" />
      <path d="M12.5 5v4M16 5v4M19.5 5v4M12.5 23v4M16 23v4M19.5 23v4M5 12.5h4M5 16h4M5 19.5h4M23 12.5h4M23 16h4M23 19.5h4" stroke={isRunning ? '#34d399' : '#67e8f9'} strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.6" fill={isRunning ? '#34d399' : '#22d3ee'} />
    </svg>
  </div>
);

const Resizer = ({ vertical, onMouseDown }) => (
  <div onMouseDown={onMouseDown} className={`flex items-center justify-center shrink-0 group bg-[#05080f] z-10 ${vertical ? 'avr-resizer-v w-[7px] cursor-col-resize' : 'avr-resizer-h h-[7px] cursor-row-resize'}`}>
    <div className={`avr-resizer-rail rounded-full transition-all duration-150 ${vertical ? 'w-[2px] h-10 group-hover:h-full' : 'h-[2px] w-10 group-hover:w-full'}`} />
  </div>
);

const NumberInput = ({ value, onChange, className = '', bare = false }) => {
  const [text, setText] = useState(String(value ?? ''));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(String(value ?? '')); }, [value, focused]);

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
      className={`${bare ? 'bg-transparent text-slate-100 text-[10.5px] font-mono text-center outline-none avr-tabular' : INPUT_CLS} ${className}`}
    />
  );
};

const ColorSwatch = ({ value, onChange }) => (
  <label title={value} className="relative w-5 h-5 rounded-md overflow-hidden border border-white/20 hover:border-cyan-400/75 cursor-pointer shrink-0 transition-all hover:scale-105">
    <span className="block w-full h-full" style={{ backgroundColor: value }} />
    <input type="color" value={value} onChange={e => onChange(e.target.value)} className="sr-only" />
  </label>
);

const TogglePill = ({ checked, disabled, onChange, label }) => (
  <label className={`inline-flex items-center gap-1.5 select-none ${disabled ? 'text-slate-600 cursor-not-allowed' : 'text-slate-300 cursor-pointer hover:text-white transition-colors'}`}>
    <span className="relative inline-flex items-center">
      <input type="checkbox" disabled={disabled} checked={checked} onChange={onChange} className="sr-only" />
      <span className={`w-6 h-3.5 rounded-full border transition-all ${disabled ? 'bg-slate-900 border-slate-800' : checked ? 'bg-cyan-500/30 border-cyan-400/70 shadow-[0_0_8px_rgba(34,211,238,.28)]' : 'bg-slate-900 border-slate-700'}`} />
      <span className={`absolute left-0.5 w-2.5 h-2.5 rounded-full transition-transform ${disabled ? 'bg-slate-700' : checked ? 'translate-x-2.5 bg-cyan-300 shadow-[0_0_6px_rgba(103,232,249,.9)]' : 'bg-slate-400'}`} />
    </span>
    <span className="text-[10px] font-medium tracking-wide">{label}</span>
  </label>
);

const ItemCard = ({ accentClass = 'bg-cyan-400', accentColor, badge, name, color, onName, onColor, onRemove, highlighted, onMouseEnter, onMouseLeave, children }) => (
  <div onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave} className={`avr-card rounded-lg pl-3 pr-2.5 py-2 space-y-2 relative overflow-hidden transition-all ${highlighted ? 'avr-card-highlight' : ''}`}>
    <span className={`absolute left-0 top-0 bottom-0 w-[3px] ${accentColor ? '' : accentClass}`} style={accentColor ? { backgroundColor: accentColor, boxShadow: `0 0 10px ${accentColor}80` } : undefined} />
    <div className="flex items-center gap-2">
      {badge}
      <input type="text" value={name} onChange={e => onName(e.target.value)} className="bg-transparent border-b border-transparent hover:border-slate-700 focus:border-cyan-400 text-slate-100 font-semibold text-[11px] flex-1 min-w-0 px-1 py-0.5 outline-none transition-colors" />
      <ColorSwatch value={color} onChange={onColor} />
      <button onClick={onRemove} title="Remove item" className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/15 transition-colors shrink-0"><X size={12} /></button>
    </div>
    {children}
  </div>
);

const RobotBlueprint = ({ hardwareConfig, hoveredId, onHover }) => {
  const w = Math.max(12, Number(hardwareConfig.baseLinkW) || 60);
  const h = Math.max(12, Number(hardwareConfig.baseLinkH) || 40);
  const parts = hardwareConfig.peripherals || [];
  const hoveredPart = useMemo(() => parts.find(p => p.id === hoveredId) || null, [parts, hoveredId]);

  const bounds = useMemo(() => {
    let minX = -w / 2 - 22, maxX = w / 2 + 22, minY = -h / 2 - 22, maxY = h / 2 + 22;
    parts.forEach(p => {
      const ox = Number(p.offsetX) || 0, oy = Number(p.offsetY) || 0;
      const pad = p.type === 'ultrasonic_sensor' || p.type === 'ir_led_sensor' ? 28 : 18;
      minX = Math.min(minX, ox - pad); maxX = Math.max(maxX, ox + pad);
      minY = Math.min(minY, oy - pad); maxY = Math.max(maxY, oy + pad);
    });
    const spanX = Math.max(100, maxX - minX), spanY = Math.max(70, maxY - minY);
    return { x: (minX + maxX - spanX) / 2, y: (minY + maxY - spanY) / 2, w: spanX, h: spanY };
  }, [w, h, parts]);

  return (
    <div className="avr-blueprint-panel relative rounded-lg border border-cyan-500/25 overflow-hidden h-[112px] w-full shrink-0 shadow-[inset_0_0_24px_rgba(2,132,199,.12)]">
      <div className="absolute top-1.5 left-2 flex items-center gap-1.5 pointer-events-none z-10">
        <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee]" />
        <span className="text-[9px] font-mono uppercase tracking-[0.16em] text-cyan-300/80">Live CAD Blueprint</span>
      </div>
      {hoveredPart ? (
        <div className="absolute top-1.5 right-2 px-1.5 py-0.5 rounded bg-slate-950/85 border border-cyan-400/40 text-[8.5px] font-mono text-cyan-200 pointer-events-none z-10 avr-tabular">
          {hoveredPart.name} · X:{hoveredPart.offsetX} Y:{hoveredPart.offsetY} · {hoveredPart.angle}°
        </div>
      ) : (
        <div className="absolute bottom-1 right-2 text-[8.5px] font-mono text-cyan-400/55 pointer-events-none">{w}×{h} px · {parts.length} parts</div>
      )}
      <svg viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`} className="w-full h-full" preserveAspectRatio="xMidYMid meet">
        <line x1={bounds.x} y1={0} x2={bounds.x + bounds.w} y2={0} stroke="rgba(56,189,248,.18)" strokeWidth="0.7" strokeDasharray="3 3" />
        <line x1={0} y1={bounds.y} x2={0} y2={bounds.y + bounds.h} stroke="rgba(56,189,248,.18)" strokeWidth="0.7" strokeDasharray="3 3" />
        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={Math.min(6, Math.min(w, h) * 0.12)} fill={hardwareConfig.baseLinkColor || '#334155'} fillOpacity=".88" stroke="#38bdf8" strokeOpacity=".72" strokeWidth="1.2" />
        <line x1={0} y1={0} x2={w * 0.36} y2={0} stroke="rgba(255,255,255,.5)" strokeWidth="1.1" strokeLinecap="round" />
        <polygon points={`${w * 0.36},-2.8 ${w * 0.44},0 ${w * 0.36},2.8`} fill="rgba(255,255,255,.72)" />
        {parts.map(p => {
          const col = p.color || PART_META[p.type]?.color || '#94a3b8';
          return (
            <g key={p.id} transform={`translate(${Number(p.offsetX) || 0},${Number(p.offsetY) || 0}) rotate(${Number(p.angle) || 0})`} onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)} className="cursor-pointer">
              {hoveredId === p.id && <circle r={12} fill={col} fillOpacity=".2" stroke={col} strokeWidth="1" strokeDasharray="2 2" />}
              {p.type === 'dc_motor' && <><rect x={-9} y={-4} width={18} height={8} rx={2} fill={col} stroke="#0f172a" strokeWidth="1" /><line x1={-6} y1={0} x2={6} y2={0} stroke="#fff" strokeOpacity=".55" strokeWidth="0.8" /></>}
              {p.type === 'ultrasonic_sensor' && <><path d="M3,0 L24,-10 A24,24 0 0,1 24,10 Z" fill="rgba(251,113,133,.18)" stroke="rgba(251,113,133,.48)" strokeWidth="0.6" /><rect x={-3} y={-7} width={6} height={14} rx={1.5} fill={col} stroke="#0f172a" strokeWidth="0.8" /><circle cx={3} cy={-3.5} r={2} fill="#e2e8f0" /><circle cx={3} cy={3.5} r={2} fill="#e2e8f0" /></>}
              {p.type === 'ir_led_sensor' && <><line x1={2} y1={0} x2={18} y2={0} stroke="rgba(192,132,252,.78)" strokeWidth="1" strokeDasharray="2 1.5" /><circle r={4.2} fill={col} stroke="#0f172a" strokeWidth="0.8" /><circle cx={1.8} cy={0} r={1.6} fill="#f5d0fe" /></>}
              {p.type === 'grabber' && <g fill="none" stroke={col} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M-2,-4 L6,-6 L11,-2.5 M-2,4 L6,6 L11,2.5" /><rect x={-5} y={-4} width={4} height={8} rx={1} fill={col} stroke="none" /></g>}
              {p.type === 'rgb_sensor' && <><path d="M3,0 L15,-6 A15,15 0 0,1 15,6 Z" fill="rgba(251,191,36,.2)" /><rect x={-4} y={-4} width={8} height={8} rx={1.8} fill={col} stroke="#0f172a" strokeWidth="0.8" /><circle cx={0} cy={-1.8} r={1} fill="#ef4444" /><circle cx={-1.6} cy={1.3} r={1} fill="#22c55e" /><circle cx={1.6} cy={1.3} r={1} fill="#3b82f6" /></>}
            </g>
          );
        })}
        <circle r={2} fill="#22d3ee" />
      </svg>
    </div>
  );
};

const HardwareConfig = ({ hardwareConfig, updateBaseLink, updatePeripheral, removePeripheral, addPeripheral, uiRefs }) => {
  const [selectedPeripheral, setSelectedPeripheral] = useState('dc_motor');
  const [hoveredId, setHoveredId] = useState(null);

  const pinSelect = (p, label, key, { analog, allowAlwaysOn, value = p[key] } = {}) => (
    <label key={key} className={CHIP_CLS}>
      <span className={`text-[9px] uppercase tracking-wider font-bold ${Number(value) >= 14 ? 'text-amber-400/90' : 'text-cyan-400/85'}`}>{label}</span>
      <select value={value} onChange={e => updatePeripheral(p.id, key, e.target.value)} className="bg-transparent text-slate-100 text-[10.5px] font-mono outline-none cursor-pointer">
        {allowAlwaysOn && <option value={-1} className="bg-[#0b101b] text-slate-100">Always On</option>}
        {analog && value < 14 && <option value={value} className="bg-[#0b101b] text-slate-100">{pinLabel(value)}</option>}
        {analog ? PIN_OPTIONS.slice(14) : PIN_OPTIONS}
      </select>
    </label>
  );

  const modeSelect = (p) => (
    <label key="measureMode" className={CHIP_CLS}>
      <span className="text-[9px] uppercase tracking-wider text-violet-400/90 font-bold">Mode</span>
      <select value={getMeasureMode(p)} onChange={e => updatePeripheral(p.id, 'measureMode', e.target.value)} className="bg-transparent text-slate-100 text-[10.5px] font-mono outline-none cursor-pointer">
        <option value="surface" className="bg-[#0b101b] text-slate-100">Surface</option>
        <option value="object" className="bg-[#0b101b] text-slate-100">Object</option>
      </select>
    </label>
  );

  return (
    <div className="space-y-2.5 text-[11px]">
      <div className="avr-card rounded-lg p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300"><Sliders size={12} /></div>
            <div>
              <div className="font-semibold text-slate-100 leading-tight">Robot Chassis</div>
              <div className="text-[9px] font-mono text-slate-500 uppercase tracking-wider">Base Link Geometry</div>
            </div>
          </div>
          <div className="flex gap-2 items-center">
            <ColorSwatch value={hardwareConfig.baseLinkColor} onChange={v => updateBaseLink('baseLinkColor', v)} />
            <label className="inline-flex items-center gap-1"><span className="text-[9px] text-cyan-400/85 font-mono font-bold">W</span><NumberInput value={hardwareConfig.baseLinkW} onChange={v => updateBaseLink('baseLinkW', v)} className="w-12" /></label>
            <label className="inline-flex items-center gap-1"><span className="text-[9px] text-cyan-400/85 font-mono font-bold">H</span><NumberInput value={hardwareConfig.baseLinkH} onChange={v => updateBaseLink('baseLinkH', v)} className="w-12" /></label>
          </div>
        </div>
        <RobotBlueprint hardwareConfig={hardwareConfig} hoveredId={hoveredId} onHover={setHoveredId} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Peripherals</span>
          <span className="text-[10px] font-mono px-1.5 py-[1px] rounded-full bg-slate-800/90 text-cyan-300 border border-slate-700/80 avr-tabular">{hardwareConfig.peripherals.length}</span>
        </div>
        <div className="flex gap-1.5 items-center">
          <div className="flex items-center gap-1.5 avr-field rounded-md px-1.5 py-0.5">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: PART_META[selectedPeripheral]?.color || '#94a3b8' }} />
            <select value={selectedPeripheral} onChange={e => setSelectedPeripheral(e.target.value)} className="bg-transparent text-slate-100 text-[10.5px] font-mono outline-none cursor-pointer">{PART_OPTIONS}</select>
          </div>
          <button onClick={() => addPeripheral(selectedPeripheral)} className="px-2.5 py-1 rounded-md bg-gradient-to-r from-indigo-500/25 to-cyan-500/25 hover:from-indigo-500/35 hover:to-cyan-500/35 text-cyan-200 border border-cyan-400/35 font-semibold flex items-center gap-1 transition-all active:scale-[0.97]">
            <Plus size={11} /> Mount
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {hardwareConfig.peripherals.length === 0 ? (
          <div className="py-6 text-center border border-dashed border-slate-800 rounded-lg text-slate-500">No peripherals mounted. Pick a part above and click <span className="text-cyan-300 font-semibold">Mount</span>.</div>
        ) : hardwareConfig.peripherals.map(p => {
          const meta = PART_META[p.type] || { rail: 'bg-slate-500', badge: 'bg-slate-800 text-slate-300 border-slate-700', icon: Cpu };
          const PartIcon = meta.icon;
          return (
            <ItemCard
              key={p.id} accentClass={meta.rail} name={p.name} color={p.color}
              highlighted={hoveredId === p.id} onMouseEnter={() => setHoveredId(p.id)} onMouseLeave={() => setHoveredId(null)}
              onName={v => updatePeripheral(p.id, 'name', v)} onColor={v => updatePeripheral(p.id, 'color', v)} onRemove={() => removePeripheral(p.id)}
              badge={
                <div className="flex items-center gap-1.5 shrink-0">
                  {p.type !== 'rgb_sensor' && (
                    <span className="w-3.5 h-3.5 rounded-full bg-[#04070d] border border-slate-800 flex items-center justify-center shadow-inner">
                      <span ref={el => { if (el) uiRefs.current.pins[p.id] = el; else delete uiRefs.current.pins[p.id]; }} className="avr-pin-led text-slate-700 text-[9px] leading-none transition-colors duration-75">●</span>
                    </span>
                  )}
                  <span className={`inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${meta.badge}`}>
                    <PartIcon size={9} />{PART_LABELS[p.type]}
                  </span>
                </div>
              }
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-1.5 border-t border-slate-800/70">
                <div className="flex flex-wrap items-center gap-1.5">
                  {p.type === 'dc_motor' && [pinSelect(p, 'PWM', 'pin'), pinSelect(p, 'DIR', 'directionPin')]}
                  {p.type === 'ir_led_sensor' && [modeSelect(p), pinSelect(p, 'LED', 'ledPin', { allowAlwaysOn: true, value: p.ledPin ?? (p.pin < 14 ? p.pin : -1) }), pinSelect(p, 'Pin', 'pin')]}
                  {p.type === 'grabber' && pinSelect(p, 'Pin', 'pin')}
                  {p.type === 'ultrasonic_sensor' && (
                    <>
                      {pinSelect(p, 'Trig', 'triggerPin')}
                      {pinSelect(p, 'Echo', 'echoPin')}
                      <label className={CHIP_CLS}><span className="text-[9px] uppercase tracking-wider text-rose-400/90 font-bold">Rng</span><NumberInput bare value={p.range ?? 400} onChange={v => updatePeripheral(p.id, 'range', v)} className="w-10" /></label>
                    </>
                  )}
                  {p.type === 'rgb_sensor' && [modeSelect(p), ...[['R', 'pinR'], ['G', 'pinG'], ['B', 'pinB']].map(([l, k]) => pinSelect(p, l, k, { analog: true }))]}
                </div>
                <div className="flex items-center gap-1.5 ml-auto bg-[#060911]/70 border border-slate-800/75 rounded-md px-1.5 py-0.5">
                  {[['X', 'offsetX'], ['Y', 'offsetY'], ['°', 'angle']].map(([l, k]) => (
                    <label key={k} className="inline-flex items-center gap-0.5"><span className="text-[9px] text-slate-500 font-mono font-bold">{l}</span><NumberInput bare value={p[k]} onChange={v => updatePeripheral(p.id, k, v)} className="w-9" /></label>
                  ))}
                </div>
              </div>
            </ItemCard>
          );
        })}
      </div>
    </div>
  );
};

const EnvironmentConfig = ({ sceneEntities, addSceneEntity, removeSceneEntity, updateSceneEntity, getEntityPose, uiRefs }) => {
  const staticCount = sceneEntities.filter(e => e.isStatic).length;
  const graspCount = sceneEntities.filter(e => !e.isStatic && e.isGraspable).length;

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
      <div className="flex flex-wrap justify-between items-center gap-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 mr-1">Arena Objects</span>
          <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/80 avr-tabular">{staticCount} STATIC</span>
          <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 avr-tabular">{sceneEntities.length - staticCount} DYN</span>
          {graspCount > 0 && <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 avr-tabular">{graspCount} GRASP</span>}
        </div>
        <button onClick={addSceneEntity} className="px-2.5 py-1 rounded-md bg-gradient-to-r from-purple-500/25 to-indigo-500/25 hover:from-purple-500/35 hover:to-indigo-500/35 text-purple-200 border border-purple-400/35 font-semibold flex items-center gap-1.5 transition-all active:scale-[0.97]">
          <Box size={11} /> Spawn Body
        </button>
      </div>

      {sceneEntities.length === 0 ? (
        <div className="py-8 px-4 text-center border border-dashed border-slate-800 rounded-xl bg-[#070b14]/50 space-y-2">
          <div className="w-10 h-10 rounded-xl mx-auto bg-purple-500/10 border border-purple-500/25 flex items-center justify-center text-purple-300"><Box size={18} /></div>
          <div className="text-slate-300 font-medium">Arena is clear</div>
          <div className="text-[10px] text-slate-500 max-w-[260px] mx-auto">Add static walls for ultrasonic sensing or dynamic graspable blocks for gripper missions.</div>
          <button onClick={addSceneEntity} className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 border border-purple-500/35 font-medium transition-colors"><Plus size={11} /> Spawn First Object</button>
        </div>
      ) : (
        <div className="space-y-2">
          {sceneEntities.map(e => {
            const pose = getEntityPose(e);
            return (
              <ItemCard
                key={e.id} accentColor={e.color || '#a855f7'} name={e.name} color={e.color}
                onName={v => updateSceneEntity(e.id, 'name', v)} onColor={v => updateSceneEntity(e.id, 'color', v)} onRemove={() => removeSceneEntity(e.id)}
                badge={
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${e.isStatic ? 'bg-slate-800/90 text-slate-300 border-slate-700' : 'bg-purple-500/15 text-purple-300 border-purple-500/35'}`}>{e.isStatic ? 'STATIC' : 'DYNAMIC'}</span>
                    {!e.isStatic && e.isGraspable && <span className="text-[8.5px] font-mono font-bold px-1 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">GRASP</span>}
                  </div>
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-1.5 bg-[#060911]/70 border border-slate-800/75 rounded-md px-1.5 py-0.5">
                      <label className="inline-flex items-center gap-0.5"><span className="text-[9px] text-slate-500 font-mono font-bold">W</span><NumberInput bare value={e.w} onChange={v => updateSceneEntity(e.id, 'w', v)} className="w-9" /></label>
                      <label className="inline-flex items-center gap-0.5"><span className="text-[9px] text-slate-500 font-mono font-bold">H</span><NumberInput bare value={e.h} onChange={v => updateSceneEntity(e.id, 'h', v)} className="w-9" /></label>
                    </div>
                    <TogglePill checked={e.isStatic} onChange={ev => updateSceneEntity(e.id, 'isStatic', ev.target.checked)} label="Static" />
                    <TogglePill disabled={e.isStatic} checked={!e.isStatic && e.isGraspable} onChange={ev => updateSceneEntity(e.id, 'isGraspable', ev.target.checked)} label="Graspable" />
                  </div>
                  <div className="flex items-center gap-1.5 bg-[#060911]/70 border border-slate-800/75 rounded-md px-1.5 py-0.5">
                    {[['X', 'x', 'x', Math.round(pose.x)], ['Y', 'y', 'y', Math.round(pose.y)], ['°', 'ang', 'angle', pose.angleDeg.toFixed(2)]].map(([label, prefix, key, val]) => (
                      <label key={key} className="inline-flex items-center gap-0.5">
                        <span className="text-[9px] text-slate-500 font-mono font-bold">{label}</span>
                        <input
                          ref={el => { if (el) uiRefs.current.arena[`${prefix}-${e.id}`] = el; else delete uiRefs.current.arena[`${prefix}-${e.id}`]; }}
                          type="text" inputMode="decimal" defaultValue={val}
                          onFocus={ev => { ev.target.dataset.focusVal = ev.target.value; }}
                          onBlur={ev => commitScenePoseField(ev.target, e, key)}
                          onKeyDown={ev => { if (ev.key === 'Enter') { delete ev.currentTarget.dataset.focusVal; ev.currentTarget.blur(); } }}
                          className="bg-transparent text-slate-100 text-[10.5px] font-mono text-center outline-none avr-tabular w-11 focus:text-cyan-300"
                        />
                      </label>
                    ))}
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

const OdometryConfig = ({ poseInputs, setPoseInputs, onApplyPoseOverride, uiRefs }) => {
  const portbRef = useRef(null);
  const yawRef = useRef(null);
  const ledRefs = useRef([]);
  const labelRefs = useRef([]);
  const needleRef = useRef(null);

  useEffect(() => {
    const syncPortB = () => {
      if (!portbRef.current) return;
      const txt = (portbRef.current.textContent || '').trim();
      const cleaned = txt.replace(/[^01]/g, '');
      const bits = /^0x[0-9a-f]+$/i.test(txt) ? parseInt(txt, 16).toString(2).padStart(8, '0').slice(-8) : (cleaned ? cleaned.padStart(8, '0').slice(-8) : '00000000');
      for (let i = 0; i < 8; i++) {
        const on = bits[i] === '1' ? '1' : '0';
        if (ledRefs.current[i]) ledRefs.current[i].dataset.on = on;
        if (labelRefs.current[i]) labelRefs.current[i].dataset.on = on;
      }
    };
    const syncYaw = () => {
      if (!yawRef.current || !needleRef.current) return;
      const v = parseFloat(yawRef.current.textContent);
      needleRef.current.style.transform = `rotate(${Number.isFinite(v) ? v : 0}deg)`;
    };
    syncPortB(); syncYaw();
    const o1 = new MutationObserver(syncPortB), o2 = new MutationObserver(syncYaw);
    if (portbRef.current) o1.observe(portbRef.current, { childList: true, characterData: true, subtree: true });
    if (yawRef.current) o2.observe(yawRef.current, { childList: true, characterData: true, subtree: true });
    return () => { o1.disconnect(); o2.disconnect(); };
  }, []);

  return (
    <div className="space-y-3 text-[11px]">
      <div className="avr-card rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5"><Zap size={12} className="text-cyan-400" /><span className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-300">PORTB Register</span></div>
          <span ref={el => { portbRef.current = el; if (el) uiRefs.current.hud.portb = el; else delete uiRefs.current.hud.portb; }} className="font-mono text-[11px] font-bold tracking-[0.18em] text-cyan-300 bg-[#05080f] px-2 py-0.5 rounded border border-cyan-500/25 avr-tabular">00000000</span>
        </div>
        <div className="grid grid-cols-8 gap-1.5 pt-0.5">
          {[7, 6, 5, 4, 3, 2, 1, 0].map((bit, i) => (
            <div key={bit} className="flex flex-col items-center gap-1">
              <div ref={el => { ledRefs.current[i] = el; }} data-on="0" className="avr-bit-led" />
              <span ref={el => { labelRefs.current[i] = el; }} data-on="0" className="avr-bit-label text-[8.5px] font-mono text-slate-500 transition-colors">PB{bit}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_1fr_1.35fr] gap-2 font-mono">
        {[['POS X', 'x'], ['POS Y', 'y']].map(([label, key]) => (
          <div key={key} className="avr-card rounded-xl p-2.5 flex flex-col justify-between">
            <span className="text-[9px] font-sans font-bold uppercase tracking-[0.14em] text-slate-500">{label}</span>
            <div className="mt-1 flex items-baseline gap-1">
              <span ref={el => { if (el) uiRefs.current.hud[key] = el; else delete uiRefs.current.hud[key]; }} className="text-base font-bold text-slate-100 avr-tabular truncate">0</span>
              <span className="text-[9px] text-cyan-400/75">PX</span>
            </div>
          </div>
        ))}
        <div className="avr-card rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[9px] font-sans font-bold uppercase tracking-[0.14em] text-slate-500 block">Heading</span>
            <div className="mt-0.5 flex items-baseline gap-0.5">
              <span ref={el => { yawRef.current = el; if (el) uiRefs.current.hud.yaw = el; else delete uiRefs.current.hud.yaw; }} className="text-base font-bold text-emerald-300 avr-tabular">0.00</span>
              <span className="text-[10px] text-emerald-400/70">°</span>
            </div>
          </div>
          <svg viewBox="0 0 48 48" className="w-11 h-11 shrink-0">
            <circle cx="24" cy="24" r="20" fill="#060b14" stroke="rgba(34,211,238,.28)" strokeWidth="1.2" />
            <circle cx="24" cy="24" r="15" fill="none" stroke="rgba(148,163,184,.12)" strokeWidth="1" strokeDasharray="2 3" />
            <path d="M24 5v3M43 24h-3M24 43v-3M5 24h3" stroke="rgba(148,163,184,.45)" strokeWidth="1.2" strokeLinecap="round" />
            <g ref={needleRef} style={{ transformOrigin: '24px 24px', transition: 'transform 60ms linear' }}>
              <polygon points="39,24 23,19.5 23,28.5" fill="#10b981" />
              <polygon points="10,24 23,20.5 23,27.5" fill="rgba(148,163,184,.45)" />
            </g>
            <circle cx="24" cy="24" r="2.6" fill="#e2e8f0" />
          </svg>
        </div>
      </div>

      <div className="avr-card rounded-xl p-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5"><Compass size={12} className="text-indigo-400" /> Position Override</div>
          <div className="flex items-center gap-1">
            {[0, 90, 180, -90].map(deg => (
              <button key={deg} type="button" onClick={() => setPoseInputs(prev => ({ ...prev, yaw: String(deg) }))} className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-900 hover:bg-indigo-500/20 text-slate-400 hover:text-cyan-300 border border-slate-800 hover:border-cyan-500/40 transition-colors">{deg}°</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[['X (px)', 'x'], ['Y (px)', 'y'], ['Yaw (°)', 'yaw']].map(([label, key]) => (
            <label key={key} className="space-y-1 block">
              <span className="text-[9.5px] text-slate-400 font-mono uppercase tracking-wider block">{label}</span>
              <input type="text" inputMode="decimal" value={poseInputs[key]} onChange={e => setPoseInputs(prev => ({ ...prev, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') onApplyPoseOverride(); }} className={`${INPUT_CLS} w-full py-1 text-xs`} />
            </label>
          ))}
        </div>
        <button onClick={onApplyPoseOverride} className="w-full py-1.5 bg-gradient-to-r from-indigo-600/30 via-indigo-500/30 to-cyan-500/30 hover:from-indigo-500/45 hover:to-cyan-500/45 text-cyan-100 border border-cyan-400/35 rounded-lg font-semibold tracking-wide transition-all active:scale-[0.99] shadow-[0_0_14px_rgba(99,102,241,.18)]">
          Apply Pose Override
        </button>
      </div>
    </div>
  );
};

export default function UIExtension(props) {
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
  const [leftWidth, setLeftWidth] = useState(50);
  const [editorHeight, setEditorHeight] = useState(65);
  const [canvasHeight, setCanvasHeight] = useState(60);
  const [dragCursor, setDragCursor] = useState(null);
  const [renamingTabId, setRenamingTabId] = useState(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [gridTheme, setGridTheme] = useState('light');
  const [logFilter, setLogFilter] = useState('all');
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [copiedUart, setCopiedUart] = useState(false);
  const [maximizedPane, setMaximizedPane] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  const dragCleanupRef = useRef(null);
  const renameInputRef = useRef(null);
  const skipBlurCommitRef = useRef(false);
  const runStartRef = useRef(null);

  useEffect(() => () => dragCleanupRef.current?.(true), []);
  useEffect(() => {
    if (!isRunning) { runStartRef.current = null; return; }
    runStartRef.current = Date.now();
    setElapsedMs(0);
    const id = setInterval(() => { if (runStartRef.current) setElapsedMs(Date.now() - runStartRef.current); }, 100);
    return () => clearInterval(id);
  }, [isRunning]);
  useEffect(() => {
    if (!maximizedPane) return;
    const onKey = (e) => { if (e.key === 'Escape') setMaximizedPane(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maximizedPane]);
  useEffect(() => {
    if (renamingTabId && !tabs.some(t => t.id === renamingTabId)) { setRenamingTabId(null); setRenamingValue(''); }
  }, [tabs, renamingTabId]);
  useEffect(() => {
    if (renamingTabId && renameInputRef.current) {
      renameInputRef.current.focus();
      const dot = renamingValue.lastIndexOf('.');
      if (dot > 0) renameInputRef.current.setSelectionRange(0, dot); else renameInputRef.current.select();
    }
  }, [renamingTabId]);

  const startRename = (tab, e) => { if (e) e.stopPropagation(); skipBlurCommitRef.current = false; onSelectTab(tab.id); setRenamingTabId(tab.id); setRenamingValue(tab.name); };
  const commitRename = (tabId, rawValue) => { onRenameTab(tabId, rawValue); setRenamingTabId(null); setRenamingValue(''); };

  const handleDrag = (e, setter, vertical) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    const rect = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!rect || (vertical ? !rect.width : !rect.height)) return;
    setDragCursor(vertical ? 'col-resize' : 'row-resize');
    const onMove = (ev) => setter(Math.max(15, Math.min(85, vertical ? ((ev.clientX - rect.left) / rect.width) * 100 : ((ev.clientY - rect.top) / rect.height) * 100)));
    const cleanup = (unmount = false) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!unmount) setDragCursor(null);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };
    const onUp = () => cleanup(false);
    dragCleanupRef.current = cleanup;
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  const copyText = (txt, setFlag) => { try { navigator.clipboard?.writeText(txt); setFlag(true); setTimeout(() => setFlag(false), 1400); } catch { /* noop */ } };
  const errorCount = useMemo(() => runtimeLogs.filter(l => l.includes('Error') || l.includes('failed') || l.includes('FATAL')).length, [runtimeLogs]);
  const visibleLogs = useMemo(() => (logFilter === 'errors' ? runtimeLogs.filter(l => l.includes('Error') || l.includes('failed') || l.includes('FATAL') || l.includes('Warning')) : runtimeLogs), [runtimeLogs, logFilter]);
  const codeStats = useMemo(() => { const c = currentTab?.content || ''; return { lines: c ? c.split('\n').length : 0, chars: c.length }; }, [currentTab?.content]);

  const isEditorMax = maximizedPane === 'editor';
  const isViewportMax = maximizedPane === 'viewport';
  const sceneGridClass = environmentMap ? 'bg-zinc-100' : gridTheme === 'blueprint' ? 'avr-grid-blueprint' : gridTheme === 'dark' ? 'avr-grid-dark' : 'avr-grid-light';

  return (
    <div className={`dark avr-root flex flex-col h-screen w-screen text-slate-100 font-sans antialiased overflow-hidden ${dragCursor ? 'select-none' : ''}`}>
      <style>{CUSTOM_STYLES}</style>
      {dragCursor && <div className="fixed inset-0 z-[9999]" style={{ cursor: dragCursor }} />}

      <header className="avr-header h-11 flex items-center px-3 gap-2.5 shrink-0 text-[11px] z-20">
        <div className="flex items-center gap-2 pr-3 border-r border-slate-800/90 shrink-0">
          <AvrCoreLogo isRunning={isRunning} />
          <div className="hidden sm:flex flex-col leading-none">
            <div className="flex items-center gap-1.5">
              <span className="font-bold tracking-tight text-white text-[12.5px]">AVR Studio</span>
              <span className="text-[9px] font-mono font-bold px-1 py-[1px] rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">SIM</span>
            </div>
            <span className="text-[9px] font-mono text-slate-500 mt-0.5 tracking-wider">ATmega328P · 16 MHz</span>
          </div>
          <div className={`ml-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${isRunning ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40 shadow-[0_0_12px_rgba(16,185,129,.22)]' : 'bg-slate-900/90 text-slate-400 border-slate-800'}`}>
            <span className="relative flex w-2 h-2">
              {isRunning && <span className="avr-ping absolute inset-0 rounded-full bg-emerald-400" />}
              <span className={`relative w-2 h-2 rounded-full ${isRunning ? 'bg-emerald-400' : 'bg-slate-500'}`} />
            </span>
            <span>{isRunning ? 'LIVE' : 'IDLE'}</span>
            {isRunning && <span className="text-emerald-200/90 avr-tabular pl-1 border-l border-emerald-500/30">{formatDuration(elapsedMs)}</span>}
          </div>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#05080f]/80 border border-slate-800/90 shrink-0">
          <button onClick={onUpload} disabled={isRunning} className={`${BTN_CLS} px-3 ${isRunning ? 'bg-slate-900/80 text-slate-600 cursor-not-allowed' : 'avr-btn-upload text-white font-semibold'}`}>
            <Play size={11} fill="currentColor" /> Upload<span className="hidden md:inline">&nbsp;&amp; Run</span>
          </button>
          <button onClick={onStop} title="Stop simulation" className={`${BTN_CLS} hover:bg-amber-500/15 text-slate-300 hover:text-amber-300`}><Square size={10} fill="currentColor" className="text-amber-400" /> Stop</button>
          <button onClick={onReset} title="Reset robot & arena" className={`${BTN_CLS} hover:bg-sky-500/15 text-slate-300 hover:text-sky-300`}><RotateCcw size={11} className="text-sky-400" /> Reset</button>
        </div>

        <div className="flex-1 min-w-0" />

        <div className="hidden lg:flex items-center gap-1.5 mr-1 font-mono text-[10px]">
          <span className="px-2 py-0.5 rounded-md bg-slate-900/80 border border-slate-800/90 text-slate-400 avr-tabular"><span className="text-cyan-400 font-bold">{hardwareConfig.peripherals.length}</span> parts</span>
          <span className="px-2 py-0.5 rounded-md bg-slate-900/80 border border-slate-800/90 text-slate-400 avr-tabular"><span className="text-purple-400 font-bold">{sceneEntities.length}</span> bodies</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <label className={`cursor-pointer ${BTN_CLS} bg-slate-900/85 hover:bg-slate-800 text-slate-200 border border-slate-800 hover:border-cyan-500/40`}>
            <Upload size={11} className="text-cyan-400" /> Import
            <input type="file" accept=".json,.zip" className="hidden" onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.name.toLowerCase().endsWith('.zip')) onImportProject(e); else onImportWorkspaceConfig(e);
            }} />
          </label>
          <button onClick={onExportProject} className={`${BTN_CLS} bg-slate-900/85 hover:bg-slate-800 text-slate-200 border border-slate-800 hover:border-indigo-500/40`}><Download size={11} className="text-indigo-400" /> Export</button>
          <button onClick={onRestoreDefaults} title="Restore defaults" className={`${BTN_CLS} bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 hover:border-rose-500/45`}><RefreshCcw size={11} /> Defaults</button>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden min-h-0">
        <div style={{ width: isEditorMax ? '100%' : isViewportMax ? '0%' : `${leftWidth}%` }} className={`flex flex-col overflow-hidden min-w-0 ${isViewportMax ? 'hidden' : ''}`}>
          <div style={{ height: isEditorMax ? '100%' : `${editorHeight}%` }} className="flex flex-col overflow-hidden bg-[#080c14] min-h-0">
            <div className="flex items-center bg-[#0a0f1a] border-b border-slate-800/85 text-[11px] shrink-0">
              <div className="flex-1 flex items-center overflow-x-auto avr-no-scrollbar min-w-0">
                {tabs.map(tab => {
                  const isActive = tab.id === currentTab.id, isRenaming = renamingTabId === tab.id;
                  return (
                    <div
                      key={tab.id} onClick={() => onSelectTab(tab.id)} onDoubleClick={(e) => startRename(tab, e)} title="Double-click to rename"
                      className={`group relative flex items-center gap-1.5 px-3 py-1.5 cursor-pointer border-r border-slate-800/80 select-none transition-all shrink-0 ${isActive ? 'bg-[#080c14] text-white font-medium' : 'bg-[#0b111e] text-slate-400 hover:bg-[#0f1729] hover:text-slate-200'}`}
                    >
                      {isActive && <span className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-indigo-500 via-cyan-400 to-indigo-500 shadow-[0_0_8px_rgba(34,211,238,.6)]" />}
                      <FileCode2 size={12} className={`shrink-0 ${isActive ? getFileAccent(tab.name) : 'text-slate-500'}`} />
                      {isRenaming ? (
                        <input
                          ref={renameInputRef} type="text" value={renamingValue}
                          onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
                          onChange={e => setRenamingValue(e.target.value)}
                          onBlur={() => { if (skipBlurCommitRef.current) { skipBlurCommitRef.current = false; return; } commitRename(tab.id, renamingValue); }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') { e.preventDefault(); skipBlurCommitRef.current = true; commitRename(tab.id, renamingValue); }
                            else if (e.key === 'Escape') { e.preventDefault(); skipBlurCommitRef.current = true; setRenamingTabId(null); setRenamingValue(''); }
                          }}
                          className="bg-[#05080f] text-slate-100 border border-cyan-400 rounded px-1 py-0 text-[11px] w-28 outline-none font-mono"
                        />
                      ) : <span className="truncate max-w-[140px]">{tab.name}</span>}
                      {!isRenaming && (
                        <div className="flex items-center gap-0.5 ml-0.5">
                          <button onClick={(e) => startRename(tab, e)} title="Rename file" className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-500 hover:text-cyan-300 hover:bg-slate-800/80 transition-opacity"><Pencil size={10} /></button>
                          {tabs.length > 1 && <button onClick={(e) => { e.stopPropagation(); onCloseTab(tab.id); }} title="Close tab" className="opacity-60 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition-all"><X size={11} /></button>}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button onClick={onAddTab} title="New sketch tab" className="px-2.5 py-1.5 text-slate-400 hover:text-cyan-300 hover:bg-slate-800/50 transition-colors shrink-0"><Plus size={13} /></button>
              </div>
              <button onClick={() => setMaximizedPane(isEditorMax ? null : 'editor')} title={isEditorMax ? 'Exit focus (Esc)' : 'Maximize editor'} className="px-2.5 py-1.5 text-slate-500 hover:text-cyan-300 border-l border-slate-800/80 transition-colors shrink-0">
                {isEditorMax ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            </div>

            <div className="flex-1 min-h-0">
              <Editor
                height="100%" defaultLanguage="cpp" path={currentTab.id} theme="avr-obsidian" beforeMount={defineAvrTheme}
                value={currentTab.content} onChange={onEditorChange}
                options={{ minimap: { enabled: false }, fontSize: 12.5, fontFamily: "'JetBrains Mono','Fira Code',ui-monospace,monospace", fontLigatures: true, lineNumbers: 'on', padding: { top: 10, bottom: 10 }, scrollBeyondLastLine: false, renderLineHighlight: 'all', cursorBlinking: 'expand', smoothScrolling: true, bracketPairColorization: { enabled: true } }}
              />
            </div>

            <div className="h-5 px-2.5 bg-[#0a0f1a] border-t border-slate-800/85 flex items-center justify-between text-[9.5px] font-mono text-slate-500 shrink-0 select-none">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-cyan-400/85 truncate">{currentTab.name}</span>
                <span className="avr-tabular">{codeStats.lines} ln</span>
                <span className="hidden sm:inline avr-tabular">{codeStats.chars} ch</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="hidden sm:inline">UTF-8</span><span>C++ / AVR</span>
                <span className={isRunning ? 'text-emerald-400' : 'text-slate-500'}>{isRunning ? '● MCU ACTIVE' : '○ READY'}</span>
              </div>
            </div>
          </div>

          {!isEditorMax && <Resizer onMouseDown={(e) => handleDrag(e, setEditorHeight, false)} />}

          <div className={`flex-1 flex overflow-hidden bg-[#060a12] text-[11px] font-mono min-h-0 ${isEditorMax ? 'hidden' : ''}`}>
            <div className="w-1/2 flex flex-col border-r border-slate-800/85 min-w-0">
              <div className="h-7 px-2 bg-[#0b111e] border-b border-slate-800/85 font-sans flex items-center justify-between gap-1 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Terminal size={11} className="text-indigo-400 shrink-0" /><span className="font-semibold text-slate-200 truncate">Output</span>
                  <button onClick={() => setLogFilter(f => (f === 'all' ? 'errors' : 'all'))} title="Filter issues" className={`text-[9px] font-mono px-1.5 py-[1px] rounded border shrink-0 ${logFilter === 'errors' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : errorCount > 0 ? 'bg-rose-500/10 text-rose-400 border-rose-500/25' : 'bg-slate-800/80 text-slate-400 border-slate-700/70'}`}>
                    {logFilter === 'errors' ? `ISSUES (${visibleLogs.length})` : errorCount > 0 ? `${errorCount} ERR` : runtimeLogs.length}
                  </button>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => copyText(runtimeLogs.join('\n'), setCopiedLogs)} title="Copy logs" className="p-1 rounded text-slate-500 hover:text-cyan-300">{copiedLogs ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}</button>
                  <button onClick={onClearLogs} className="text-[10px] px-1.5 py-0.5 rounded text-slate-500 hover:text-slate-200">Clear</button>
                </div>
              </div>
              <div ref={runtimeLogRef} className="avr-scroll flex-1 p-2 overflow-y-auto space-y-1 leading-relaxed text-[10.5px]">
                {visibleLogs.length === 0 ? (
                  <div className="text-slate-600 italic">{logFilter === 'errors' ? '// no warnings or errors' : '// ready for build output...'}</div>
                ) : visibleLogs.map((log, i) => {
                  const isErr = log.includes('Error') || log.includes('failed') || log.includes('FATAL');
                  const isWarn = !isErr && log.includes('Warning');
                  const isOk = !isErr && !isWarn && log.includes('successful');
                  return (
                    <div key={i} className={`flex items-start gap-1.5 pl-1.5 border-l-2 ${isErr ? 'border-rose-500/80 text-rose-300 bg-rose-500/5 rounded-r py-0.5' : isWarn ? 'border-amber-500/80 text-amber-300 bg-amber-500/5 rounded-r py-0.5' : isOk ? 'border-emerald-500/80 text-emerald-300' : 'border-slate-800 text-slate-300'}`}>
                      <span className={`text-[8.5px] font-bold px-1 rounded mt-0.5 shrink-0 ${isErr ? 'bg-rose-500/20 text-rose-300' : isWarn ? 'bg-amber-500/20 text-amber-300' : isOk ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800/90 text-slate-500'}`}>{isErr ? 'ERR' : isWarn ? 'WRN' : isOk ? 'OK' : 'SYS'}</span>
                      <span className="break-words min-w-0">{log}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="w-1/2 flex flex-col min-w-0">
              <div className="h-7 px-2 bg-[#0b111e] border-b border-slate-800/85 font-sans flex items-center justify-between gap-1 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Activity size={11} className={isRunning ? 'text-emerald-400 shrink-0' : 'text-emerald-600 shrink-0'} /><span className="font-semibold text-slate-200 truncate">Serial</span>
                  <span className="text-[9px] px-1.5 py-[1px] rounded bg-emerald-500/10 text-emerald-300/90 border border-emerald-500/25 font-mono shrink-0">115200</span>
                  {isRunning && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => copyText(uartConsoleRef.current?.textContent || '', setCopiedUart)} title="Copy serial" className="p-1 rounded text-slate-500 hover:text-emerald-300">{copiedUart ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}</button>
                  <button onClick={() => { if (uartConsoleRef.current) uartConsoleRef.current.textContent = ''; }} className="text-[10px] px-1.5 py-0.5 rounded text-slate-500 hover:text-slate-200">Clear</button>
                </div>
              </div>
              <div ref={uartConsoleRef} className="avr-uart avr-scroll flex-1 p-2 overflow-y-auto whitespace-pre-wrap text-emerald-300/95 leading-relaxed text-[10.5px]" />
            </div>
          </div>
        </div>

        {!maximizedPane && <Resizer vertical onMouseDown={(e) => handleDrag(e, setLeftWidth, true)} />}

        <div style={{ width: isViewportMax ? '100%' : isEditorMax ? '0%' : undefined }} className={`flex-1 flex flex-col overflow-hidden min-w-0 ${isEditorMax ? 'hidden' : ''}`}>
          <div style={{ height: isViewportMax ? '100%' : `${canvasHeight}%` }} className={`flex flex-col overflow-hidden bg-[#090e19] min-h-0 relative ${isRunning ? 'avr-viewport-live' : ''}`}>
            <div className="h-8 flex items-center justify-between px-2.5 bg-[#0b111e] border-b border-slate-800/85 text-[11px] shrink-0 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Compass size={13} className={isRunning ? 'text-emerald-400 shrink-0' : 'text-cyan-400 shrink-0'} />
                <span className="font-semibold text-slate-100 truncate">Simulation Arena</span>
                <span className={`hidden sm:inline-flex text-[9px] font-mono px-1.5 py-[1px] rounded border shrink-0 ${isRunning ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' : 'bg-slate-900 text-slate-500 border-slate-800'}`}>{isRunning ? '● SIM ACTIVE' : 'STANDBY'}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!environmentMap && (
                  <div className="flex items-center p-0.5 rounded-md bg-[#05080f] border border-slate-800/90" title="Arena grid surface">
                    {[{ id: 'light', icon: Sun, title: 'Drafting Light' }, { id: 'blueprint', icon: Grid, title: 'Blueprint CAD' }, { id: 'dark', icon: Moon, title: 'Dark Lab' }].map(({ id, icon: Icon, title }) => (
                      <button key={id} onClick={() => setGridTheme(id)} title={title} className={`p-1 rounded transition-colors ${gridTheme === id ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-500 hover:text-slate-300'}`}><Icon size={10} /></button>
                    ))}
                  </div>
                )}
                {environmentMap && (
                  <button onClick={onClearMap} className="px-2 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center gap-1 transition-colors"><Trash2 size={10} /> Clear Map</button>
                )}
                <label className="px-2 py-0.5 rounded-md bg-slate-800/90 hover:bg-slate-700/90 text-slate-200 border border-slate-700/80 hover:border-cyan-500/40 flex items-center gap-1.5 cursor-pointer transition-colors">
                  <ImagePlus size={11} className="text-cyan-400" /><span className="hidden sm:inline">Import Map</span>
                  <input type="file" accept="image/*" className="hidden" onChange={onImportMap} />
                </label>
                <button onClick={() => setMaximizedPane(isViewportMax ? null : 'viewport')} title={isViewportMax ? 'Exit focus (Esc)' : 'Maximize arena'} className="p-1 rounded-md text-slate-400 hover:text-cyan-300 hover:bg-slate-800/80 transition-colors">
                  {isViewportMax ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                </button>
              </div>
            </div>

            <div className="flex-1 relative overflow-hidden min-h-0">
              <div
                ref={sceneRef}
                className={`w-full h-full relative overflow-hidden ${sceneGridClass}`}
                style={environmentMap ? { backgroundImage: `url(${environmentMap})`, backgroundSize: 'auto', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' } : undefined}
              />
              <div className="pointer-events-none absolute inset-2 z-10">
                <span className={`absolute top-0 left-0 w-3.5 h-3.5 border-t-2 border-l-2 rounded-tl-sm ${isRunning ? 'border-emerald-400/85' : 'border-cyan-500/55'}`} />
                <span className={`absolute top-0 right-0 w-3.5 h-3.5 border-t-2 border-r-2 rounded-tr-sm ${isRunning ? 'border-emerald-400/85' : 'border-cyan-500/55'}`} />
                <span className={`absolute bottom-0 left-0 w-3.5 h-3.5 border-b-2 border-l-2 rounded-bl-sm ${isRunning ? 'border-emerald-400/85' : 'border-cyan-500/55'}`} />
                <span className={`absolute bottom-0 right-0 w-3.5 h-3.5 border-b-2 border-r-2 rounded-br-sm ${isRunning ? 'border-emerald-400/85' : 'border-cyan-500/55'}`} />
              </div>
              {environmentMap && <div className="pointer-events-none absolute bottom-2.5 left-3.5 px-2 py-0.5 rounded bg-slate-950/75 backdrop-blur-sm border border-cyan-500/30 text-[9px] font-mono text-cyan-300 uppercase tracking-wider z-10">Custom Map Loaded</div>}
            </div>
          </div>

          {!isViewportMax && <Resizer onMouseDown={(e) => handleDrag(e, setCanvasHeight, false)} />}

          <div className={`flex-1 flex flex-col overflow-hidden bg-[#070b14] min-h-0 ${isViewportMax ? 'hidden' : ''}`}>
            <div className="flex items-center px-2 pt-1.5 gap-1 bg-[#0b111e] border-b border-slate-800/85 text-[11px] shrink-0">
              {CONFIG_TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                const count = id === 'hardware' ? hardwareConfig.peripherals.length : id === 'environment' ? sceneEntities.length : null;
                return (
                  <button key={id} onClick={() => setActiveTab(id)} className={`relative px-3 py-1.5 rounded-t-lg flex items-center gap-1.5 font-medium border-t border-x transition-all ${active ? 'bg-[#070b14] text-white border-slate-800/90 -mb-px pb-[7px]' : 'bg-transparent text-slate-400 hover:text-slate-200 border-transparent hover:bg-slate-800/30'}`}>
                    {active && <span className="absolute top-0 left-1 right-1 h-[2px] rounded-full bg-gradient-to-r from-indigo-500 via-cyan-400 to-indigo-500 shadow-[0_0_8px_rgba(34,211,238,.65)]" />}
                    <Icon size={12} className={active ? 'text-cyan-400' : 'text-slate-500'} />
                    <span>{label}</span>
                    {count !== null && <span className={`text-[9px] font-mono px-1.5 py-[1px] rounded-full avr-tabular ${active ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30' : 'bg-slate-800/80 text-slate-500'}`}>{count}</span>}
                  </button>
                );
              })}
            </div>
            <div className="avr-scroll flex-1 overflow-y-auto p-3">
              {activeTab === 'hardware' && <HardwareConfig hardwareConfig={hardwareConfig} updateBaseLink={updateBaseLink} updatePeripheral={updatePeripheral} removePeripheral={removePeripheral} addPeripheral={addPeripheral} uiRefs={uiRefs} />}
              {activeTab === 'environment' && <EnvironmentConfig sceneEntities={sceneEntities} addSceneEntity={addSceneEntity} removeSceneEntity={removeSceneEntity} updateSceneEntity={updateSceneEntity} getEntityPose={getEntityPose} uiRefs={uiRefs} />}
              {activeTab === 'odometry' && <OdometryConfig poseInputs={poseInputs} setPoseInputs={setPoseInputs} onApplyPoseOverride={onApplyPoseOverride} uiRefs={uiRefs} />}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}