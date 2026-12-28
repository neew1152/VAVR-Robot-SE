import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import Editor from '@monaco-editor/react';
import {
  Play, Square, RotateCcw, Download, Upload,
  RefreshCcw, ImagePlus, Trash2, X, Box, Plus,
  Cpu, Terminal, Activity, Compass, Layers, Pencil,
  FileCode2, Sliders, Maximize2, Minimize2, Copy, Check,
  Grid, Sun, Moon, Zap, Crosshair, Gauge, Radio, Eye, Palette,
  Search, Volume2, VolumeX, AlertTriangle
} from 'lucide-react';

const SKINS = {
  cyan:    { id: 'cyan',    label: 'OBSIDIAN', dot: '#22d3ee', monaco: 'avr-obsidian', hex: '#22d3ee', hex2: '#6366f1', bg: '#05080f' },
  amber:   { id: 'amber',   label: 'APOLLO',   dot: '#fbbf24', monaco: 'avr-apollo',   hex: '#fbbf24', hex2: '#f97316', bg: '#080603' },
  matrix:  { id: 'matrix',  label: 'PHOSPHOR', dot: '#10b981', monaco: 'avr-matrix',   hex: '#34d399', hex2: '#06b6d4', bg: '#030806' },
  crimson: { id: 'crimson', label: 'NERV',     dot: '#fb7185', monaco: 'avr-nerv',     hex: '#fb7185', hex2: '#a855f7', bg: '#090407' },
};

const CUSTOM_STYLES = `
  .avr-root {
    --avr-bg: #05080f;
    --avr-panel: #0a0f1c;
    --avr-elev: #0f172a;
    --avr-a1: #22d3ee;
    --avr-a2: #6366f1;
    --avr-a1-rgb: 34,211,238;
    --avr-a2-rgb: 99,102,241;
    --avr-ok: #10b981;
    background:
      radial-gradient(ellipse 85% 48% at 15% -12%, rgba(var(--avr-a2-rgb),.18), transparent 62%),
      radial-gradient(ellipse 68% 44% at 88% -10%, rgba(var(--avr-a1-rgb),.15), transparent 58%),
      radial-gradient(circle at 50% 110%, rgba(var(--avr-a1-rgb),.06), transparent 50%),
      var(--avr-bg);
    color: #f1f5f9;
  }
  .avr-root[data-skin="amber"] {
    --avr-bg: #090603; --avr-panel: #120c06; --avr-elev: #1a1108;
    --avr-a1: #fbbf24; --avr-a2: #f97316; --avr-a1-rgb: 251,191,36; --avr-a2-rgb: 249,115,22;
  }
  .avr-root[data-skin="matrix"] {
    --avr-bg: #030906; --avr-panel: #06120c; --avr-elev: #0a1b12;
    --avr-a1: #34d399; --avr-a2: #06b6d4; --avr-a1-rgb: 52,211,153; --avr-a2-rgb: 6,182,212;
  }
  .avr-root[data-skin="crimson"] {
    --avr-bg: #090407; --avr-panel: #13080e; --avr-elev: #1c0c16;
    --avr-a1: #fb7185; --avr-a2: #a855f7; --avr-a1-rgb: 251,113,133; --avr-a2-rgb: 168,85,247;
  }
  .avr-header {
    position: relative;
    background: linear-gradient(180deg, rgba(16,22,36,.95), rgba(7,10,18,.97));
    border-bottom: 1px solid rgba(var(--avr-a1-rgb),.18);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.045), 0 10px 32px rgba(0,0,0,.52);
  }
  .avr-energy-bar {
    position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; overflow: hidden; pointer-events: none;
    background: linear-gradient(90deg, transparent, rgba(var(--avr-a1-rgb),.28), rgba(var(--avr-a2-rgb),.28), transparent);
  }
  .avr-energy-bar[data-live="1"]::after {
    content: ""; position: absolute; top: 0; bottom: 0; width: 32%;
    background: linear-gradient(90deg, transparent, #10b981, var(--avr-a1), var(--avr-a2), transparent);
    box-shadow: 0 0 12px var(--avr-a1);
    animation: avr-sweep 2.1s linear infinite;
  }
  .avr-card {
    background: linear-gradient(180deg, rgba(20,27,44,.78), rgba(9,13,24,.92));
    border: 1px solid rgba(148,163,184,.14);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.05), 0 6px 20px rgba(0,0,0,.3);
    backdrop-filter: blur(8px);
  }
  .avr-card:hover { border-color: rgba(var(--avr-a1-rgb),.34); }
  .avr-card-highlight {
    border-color: rgba(var(--avr-a1-rgb),.85) !important;
    box-shadow: inset 0 1px 0 rgba(var(--avr-a1-rgb),.25), 0 0 0 1px rgba(var(--avr-a1-rgb),.3), 0 0 22px rgba(var(--avr-a1-rgb),.22) !important;
  }
  .avr-chamfer { clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px); }
  .avr-field {
    background: rgba(3,6,12,.82);
    border: 1px solid rgba(148,163,184,.18);
    box-shadow: inset 0 1px 3px rgba(0,0,0,.55);
    color: #e2e8f0;
    transition: border-color .14s ease, box-shadow .14s ease;
  }
  .avr-field:hover { border-color: rgba(var(--avr-a1-rgb),.4); }
  .avr-field:focus {
    outline: none; border-color: var(--avr-a1);
    box-shadow: 0 0 0 2px rgba(var(--avr-a1-rgb),.2), inset 0 1px 2px rgba(0,0,0,.6);
  }
  .avr-scroll { scrollbar-width: thin; scrollbar-color: rgba(var(--avr-a1-rgb),.32) transparent; }
  .avr-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
  .avr-scroll::-webkit-scrollbar-thumb { background: rgba(148,163,184,.28); border-radius: 99px; }
  .avr-scroll::-webkit-scrollbar-thumb:hover { background: rgba(var(--avr-a1-rgb),.65); }
  .avr-no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
  .avr-no-scrollbar::-webkit-scrollbar { display: none; }
  .avr-accent-text { color: var(--avr-a1); }
  .avr-reticle { border-color: rgba(var(--avr-a1-rgb),.72); }
  .avr-accent-pill {
    background: rgba(var(--avr-a1-rgb),.14);
    border-color: rgba(var(--avr-a1-rgb),.38);
    color: var(--avr-a1);
    box-shadow: 0 0 12px rgba(var(--avr-a1-rgb),.14);
  }
  .avr-tab-bar {
    background: linear-gradient(90deg, var(--avr-a2), var(--avr-a1), var(--avr-a2));
    box-shadow: 0 0 10px rgba(var(--avr-a1-rgb),.75);
  }
  .avr-btn-launch {
    position: relative; overflow: hidden;
    background: linear-gradient(135deg, #10b981, #059669 48%, var(--avr-a1));
    box-shadow: 0 0 22px rgba(16,185,129,.42), inset 0 1px 0 rgba(255,255,255,.35);
    transition: transform .12s ease, filter .15s ease, box-shadow .18s ease;
  }
  .avr-btn-launch:hover { filter: brightness(1.1); box-shadow: 0 0 30px rgba(var(--avr-a1-rgb),.55), inset 0 1px 0 rgba(255,255,255,.45); }
  .avr-btn-launch::after {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(110deg, transparent 22%, rgba(255,255,255,.3) 50%, transparent 78%);
    transform: translateX(-130%); transition: transform .65s ease;
  }
  .avr-btn-launch:hover::after { transform: translateX(130%); }
  .avr-grid-light {
    background: #f1f5f9;
    background-image: linear-gradient(to right,rgba(148,163,184,.17) 1px,transparent 1px), linear-gradient(to bottom,rgba(148,163,184,.17) 1px,transparent 1px), radial-gradient(circle,rgba(100,116,139,.48) 1.1px,transparent 1.1px);
    background-size: 96px 96px, 96px 96px, 24px 24px; background-position: center;
  }
  .avr-grid-blueprint {
    background: #08203c;
    background-image: linear-gradient(to right,rgba(125,211,252,.22) 1px,transparent 1px), linear-gradient(to bottom,rgba(125,211,252,.22) 1px,transparent 1px), linear-gradient(to right,rgba(125,211,252,.08) 1px,transparent 1px), linear-gradient(to bottom,rgba(125,211,252,.08) 1px,transparent 1px);
    background-size: 96px 96px, 96px 96px, 24px 24px, 24px 24px; background-position: center;
  }
  .avr-grid-dark {
    background: #090e19;
    background-image: linear-gradient(to right,rgba(var(--avr-a1-rgb),.14) 1px,transparent 1px), linear-gradient(to bottom,rgba(var(--avr-a1-rgb),.14) 1px,transparent 1px), radial-gradient(circle,rgba(148,163,184,.26) 1px,transparent 1px);
    background-size: 96px 96px, 96px 96px, 24px 24px; background-position: center;
  }
  .avr-grid-void {
    background: radial-gradient(circle at center, #141c2f 0%, #060910 85%);
  }
  .avr-ruler-x {
    background-image: repeating-linear-gradient(90deg, rgba(var(--avr-a1-rgb),.45) 0 1px, transparent 1px 16px), repeating-linear-gradient(90deg, rgba(var(--avr-a1-rgb),.8) 0 1px, transparent 1px 64px);
    background-size: 100% 4px, 100% 7px; background-repeat: repeat-x; background-position: top;
  }
  .avr-ruler-y {
    background-image: repeating-linear-gradient(180deg, rgba(var(--avr-a1-rgb),.45) 0 1px, transparent 1px 16px), repeating-linear-gradient(180deg, rgba(var(--avr-a1-rgb),.8) 0 1px, transparent 1px 64px);
    background-size: 4px 100%, 7px 100%; background-repeat: repeat-y; background-position: left;
  }
  .avr-scanlines {
    background: repeating-linear-gradient(to bottom, rgba(var(--avr-a1-rgb),.045) 0 1px, transparent 1px 4px);
  }
  .avr-blueprint-panel {
    background: radial-gradient(circle at center, rgba(var(--avr-a1-rgb),.08), transparent 68%), #050d1a;
    background-image: linear-gradient(to right,rgba(var(--avr-a1-rgb),.085) 1px,transparent 1px), linear-gradient(to bottom,rgba(var(--avr-a1-rgb),.085) 1px,transparent 1px);
    background-size: 16px 16px;
  }
  .avr-uart {
    background: repeating-linear-gradient(to bottom, rgba(16,185,129,.028) 0 1px, transparent 1px 3px), #04080f;
  }
  .avr-uart:empty::before { content: "// awaiting 115200 baud telemetry stream..."; color: rgba(52,211,153,.38); font-style: italic; }
  .avr-pin-led { text-shadow: 0 0 8px currentColor, 0 0 16px currentColor; }
  .avr-bit-led {
    width: 100%; height: 12px; border-radius: 3px;
    background: rgba(15,23,42,.95); border: 1px solid rgba(100,116,139,.28);
    box-shadow: inset 0 1px 3px rgba(0,0,0,.8); transition: all 85ms ease;
  }
  .avr-bit-led[data-on="1"] {
    background: linear-gradient(180deg, #ffffffaa 0%, var(--avr-a1) 35%, var(--avr-a2) 100%);
    border-color: rgba(255,255,255,.72);
    box-shadow: 0 0 12px rgba(var(--avr-a1-rgb),.85), 0 0 22px rgba(var(--avr-a1-rgb),.36), inset 0 1px 0 #fff;
  }
  .avr-bit-label[data-on="1"] { color: var(--avr-a1); font-weight: 700; }
  .avr-rx-led { background: #1e293b; transition: background 90ms ease, box-shadow 90ms ease; }
  .avr-rx-led[data-flash="1"] { background: #34d399; box-shadow: 0 0 10px #34d399, 0 0 18px rgba(52,211,153,.55); }
  .avr-sonar-cone { animation: avr-sonar-pulse 2.1s ease-in-out infinite; transform-origin: 3px 0px; }
  .avr-radar-spin { animation: avr-spin 6.5s linear infinite; transform-origin: 0px 0px; }
  .avr-logo-spin { animation: avr-spin 10s linear infinite; transform-origin: 16px 16px; }
  .avr-viewport-live { animation: avr-live-border 2.2s ease-in-out infinite; }
  .avr-ping { animation: avr-ping-slow 1.5s cubic-bezier(0,0,.2,1) infinite; }
  .avr-eq-bar { animation: avr-eq 0.75s ease-in-out infinite alternate; transform-origin: bottom; }
  .avr-scan-beam {
    background: linear-gradient(180deg, transparent, rgba(var(--avr-a1-rgb),.22), transparent);
    animation: avr-scan-y 1.8s ease-out 1 forwards;
  }
  .avr-tabular { font-variant-numeric: tabular-nums; }
  .avr-resizer-rail { background: rgba(148,163,184,.2); }
  .avr-resizer-v:hover .avr-resizer-rail, .avr-resizer-v:active .avr-resizer-rail { background: linear-gradient(180deg,var(--avr-a2),var(--avr-a1),var(--avr-a2)); box-shadow: 0 0 12px rgba(var(--avr-a1-rgb),.75); }
  .avr-resizer-h:hover .avr-resizer-rail, .avr-resizer-h:active .avr-resizer-rail { background: linear-gradient(90deg,var(--avr-a2),var(--avr-a1),var(--avr-a2)); box-shadow: 0 0 12px rgba(var(--avr-a1-rgb),.75); }
  @keyframes avr-sweep { 0% { left: -34%; } 100% { left: 102%; } }
  @keyframes avr-spin { to { transform: rotate(360deg); } }
  @keyframes avr-sonar-pulse { 0%,100% { opacity: .55; transform: scale(.96); } 50% { opacity: 1; transform: scale(1.06); } }
  @keyframes avr-live-border {
    0%, 100% { box-shadow: inset 0 0 0 1px rgba(16,185,129,.5), 0 0 22px rgba(16,185,129,.18); }
    50% { box-shadow: inset 0 0 0 1px rgba(var(--avr-a1-rgb),.75), 0 0 32px rgba(var(--avr-a1-rgb),.28); }
  }
  @keyframes avr-ping-slow { 0% { transform: scale(.95); opacity: .9; } 70%, 100% { transform: scale(2.25); opacity: 0; } }
  @keyframes avr-eq { 0% { transform: scaleY(.25); } 100% { transform: scaleY(1); } }
  @keyframes avr-scan-y { 0% { transform: translateY(-100%); opacity: .9; } 100% { transform: translateY(500%); opacity: 0; } }
`;

const INPUT_CLS = 'avr-field rounded-md px-1.5 py-0.5 text-[11px] text-center font-mono avr-tabular';
const BTN_CLS = 'px-2.5 py-1 rounded-md flex items-center gap-1.5 font-medium transition-all duration-150 active:scale-[0.96] whitespace-nowrap';
const CHIP_CLS = 'inline-flex items-center gap-1 bg-[#04070e]/80 border border-slate-800/90 rounded-md px-1.5 py-0.5';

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
  { id: 'environment', label: 'Arena', icon: Layers },
  { id: 'odometry', label: 'Flight Deck', icon: Compass },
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
const formatBytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const getPartPins = (p) => {
  if (p.type === 'dc_motor') return [p.pin, p.directionPin];
  if (p.type === 'ultrasonic_sensor') return [p.triggerPin, p.echoPin];
  if (p.type === 'rgb_sensor') return [p.pinR, p.pinG, p.pinB];
  if (p.type === 'ir_led_sensor') {
    const led = p.ledPin ?? (p.pin < 14 ? p.pin : -1);
    return led >= 0 && led !== p.pin ? [p.pin, led] : [p.pin];
  }
  return [p.pin];
};

const safeGetLS = (k, fallback) => { try { return window.localStorage.getItem(k) || fallback; } catch { return fallback; } };
const safeSetLS = (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* noop */ } };

const playTone = (enabled, kind) => {
  if (!enabled) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = playTone.ctx || (playTone.ctx = new AC());
    if (ctx.state === 'suspended') ctx.resume();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    const now = ctx.currentTime;
    const cfg = {
      launch: { f1: 320, f2: 880, dur: 0.14, type: 'triangle', vol: 0.06 },
      stop:   { f1: 520, f2: 200, dur: 0.12, type: 'sine', vol: 0.05 },
      tick:   { f1: 720, f2: 640, dur: 0.04, type: 'sine', vol: 0.03 },
      reset:  { f1: 420, f2: 560, dur: 0.09, type: 'square', vol: 0.028 },
    }[kind] || { f1: 600, f2: 600, dur: 0.05, type: 'sine', vol: 0.03 };
    osc.type = cfg.type;
    osc.frequency.setValueAtTime(cfg.f1, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, cfg.f2), now + cfg.dur);
    gain.gain.setValueAtTime(cfg.vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + cfg.dur);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(now); osc.stop(now + cfg.dur + 0.02);
  } catch { /* silent fallback */ }
};

const defineAvrThemes = (monaco) => {
  const defs = {
    'avr-obsidian': { bg: '070b14', hl: '111a2c99', kw: 'c084fc', ty: '22d3ee', st: '34d399', nm: 'fbbf24', cr: '22d3ee', cm: '52637a' },
    'avr-apollo':   { bg: '0c0804', hl: '21140899', kw: 'fb923c', ty: 'fde047', st: 'a3e635', nm: '38bdf8', cr: 'fbbf24', cm: '6e5c45' },
    'avr-matrix':   { bg: '040a07', hl: '0a1d1499', kw: '34d399', ty: '22d3ee', st: 'a3e635', nm: 'facc15', cr: '34d399', cm: '3e6653' },
    'avr-nerv':     { bg: '0b0509', hl: '210b1799', kw: 'fb7185', ty: 'c084fc', st: '34d399', nm: 'fbbf24', cr: 'fb7185', cm: '6d495b' },
  };
  Object.entries(defs).forEach(([name, t]) => {
    try {
      monaco.editor.defineTheme(name, {
        base: 'vs-dark', inherit: true,
        rules: [
          { token: 'comment', foreground: t.cm, fontStyle: 'italic' },
          { token: 'keyword', foreground: t.kw, fontStyle: 'bold' },
          { token: 'type', foreground: t.ty },
          { token: 'string', foreground: t.st },
          { token: 'number', foreground: t.nm },
          { token: 'preproc', foreground: t.kw },
        ],
        colors: {
          'editor.background': `#${t.bg}`, 'editor.foreground': '#e2e8f0',
          'editor.lineHighlightBackground': `#${t.hl}`, 'editor.selectionBackground': `#${t.cr}30`,
          'editorCursor.foreground': `#${t.cr}`, 'editorLineNumber.foreground': '#475569',
          'editorLineNumber.activeForeground': `#${t.cr}`, 'editorGutter.background': `#${t.bg}`,
          'editorIndentGuide.background': '#1e293b88', 'editorBracketMatch.border': `#${t.cr}99`,
          'editorWidget.background': `#${t.bg}`,
        }
      });
    } catch { /* fallback to vs-dark */ }
  });
};

const AvrCoreLogo = ({ isRunning, skin }) => (
  <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
    {isRunning && <span className="absolute inset-0 rounded-lg bg-emerald-500/30 blur-md animate-pulse" />}
    <svg viewBox="0 0 32 32" className="w-8 h-8 relative">
      <defs>
        <linearGradient id="avrCoreGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isRunning ? '#10b981' : skin.hex2} />
          <stop offset="100%" stopColor={isRunning ? '#34d399' : skin.hex} />
        </linearGradient>
      </defs>
      <polygon points="16,1.5 29,9 29,23 16,30.5 3,23 3,9" fill="url(#avrCoreGrad)" fillOpacity=".15" stroke="url(#avrCoreGrad)" strokeWidth="1.4" />
      <circle cx="16" cy="16" r="10.5" fill="none" stroke="url(#avrCoreGrad)" strokeOpacity=".45" strokeWidth="1" strokeDasharray="3 3" className={isRunning ? 'avr-logo-spin' : ''} />
      <rect x="10.5" y="10.5" width="11" height="11" rx="2" fill="#05080f" stroke="url(#avrCoreGrad)" strokeWidth="1.2" />
      <path d="M13 7v3.5M16 7v3.5M19 7v3.5M13 21.5V25M16 21.5V25M19 21.5V25M7 13h3.5M7 16h3.5M7 19h3.5M21.5 13H25M21.5 16H25M21.5 19H25" stroke="url(#avrCoreGrad)" strokeWidth="1.15" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.6" fill={isRunning ? '#34d399' : skin.hex} />
    </svg>
  </div>
);

const SignalPulse = ({ active }) => (
  <div className="flex items-end gap-[2px] h-3 w-4 shrink-0" aria-hidden="true">
    {[0.0, 0.2, 0.4, 0.15].map((delay, i) => (
      <span
        key={i}
        className={`w-[2.5px] h-full rounded-full ${active ? 'bg-emerald-400 avr-eq-bar' : 'bg-slate-600 scale-y-[0.28]'}`}
        style={active ? { animationDelay: `${delay}s` } : undefined}
      />
    ))}
  </div>
);

const Resizer = ({ vertical, onMouseDown }) => (
  <div onMouseDown={onMouseDown} className={`flex items-center justify-center shrink-0 group bg-black/50 z-10 ${vertical ? 'avr-resizer-v w-[7px] cursor-col-resize' : 'avr-resizer-h h-[7px] cursor-row-resize'}`}>
    <div className={`avr-resizer-rail rounded-full transition-all duration-150 ${vertical ? 'w-[2px] h-12 group-hover:h-full' : 'h-[2px] w-12 group-hover:w-full'}`} />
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
      type="text" inputMode="decimal" value={text}
      onFocus={() => setFocused(true)}
      onChange={e => { setText(e.target.value); commit(e.target.value, false); }}
      onBlur={e => { setFocused(false); commit(e.target.value.trim(), true); }}
      className={`${bare ? 'bg-transparent text-slate-100 text-[10.5px] font-mono text-center outline-none avr-tabular' : INPUT_CLS} ${className}`}
    />
  );
};

const ColorSwatch = ({ value, onChange }) => (
  <label title={value} className="relative w-5 h-5 rounded-md overflow-hidden border border-white/25 hover:border-white/70 cursor-pointer shrink-0 transition-all hover:scale-110">
    <span className="block w-full h-full" style={{ backgroundColor: value }} />
    <input type="color" value={value} onChange={e => onChange(e.target.value)} className="sr-only" />
  </label>
);

const TogglePill = ({ checked, disabled, onChange, label }) => (
  <label className={`inline-flex items-center gap-1.5 select-none ${disabled ? 'text-slate-600 cursor-not-allowed' : 'text-slate-300 cursor-pointer hover:text-white transition-colors'}`}>
    <span className="relative inline-flex items-center">
      <input type="checkbox" disabled={disabled} checked={checked} onChange={onChange} className="sr-only" />
      <span className={`w-6 h-3.5 rounded-full border transition-all ${disabled ? 'bg-slate-900 border-slate-800' : checked ? 'avr-accent-pill' : 'bg-slate-900 border-slate-700'}`} />
      <span className={`absolute left-0.5 w-2.5 h-2.5 rounded-full transition-transform ${disabled ? 'bg-slate-700' : checked ? 'translate-x-2.5 bg-white shadow-[0_0_8px_var(--avr-a1)]' : 'bg-slate-400'}`} />
    </span>
    <span className="text-[10px] font-medium tracking-wide">{label}</span>
  </label>
);

const ItemCard = ({ accentClass = 'bg-cyan-400', accentColor, cardRef, badge, name, color, onName, onColor, onRemove, highlighted, onMouseEnter, onMouseLeave, children }) => (
  <div ref={cardRef} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave} className={`avr-card rounded-lg pl-3 pr-2.5 py-2 space-y-2 relative overflow-hidden transition-all ${highlighted ? 'avr-card-highlight' : ''}`}>
    <span className={`absolute left-0 top-0 bottom-0 w-[3px] ${accentColor ? '' : accentClass}`} style={accentColor ? { backgroundColor: accentColor, boxShadow: `0 0 10px ${accentColor}99` } : undefined} />
    <div className="flex items-center gap-2">
      {badge}
      <input type="text" value={name} onChange={e => onName(e.target.value)} className="bg-transparent border-b border-transparent hover:border-slate-700 focus:border-white text-slate-100 font-semibold text-[11px] flex-1 min-w-0 px-1 py-0.5 outline-none transition-colors" />
      <ColorSwatch value={color} onChange={onColor} />
      <button onClick={onRemove} title="Remove item" className="p-1 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/15 transition-colors shrink-0"><X size={12} /></button>
    </div>
    {children}
  </div>
);

const PinMatrixBar = ({ peripherals, hoveredId, onHover, onJump }) => {
  const { pinOwners, conflicts } = useMemo(() => {
    const owners = {};
    const conf = new Set();
    peripherals.forEach(p => {
      getPartPins(p).forEach(pin => {
        const n = Number(pin);
        if (!Number.isFinite(n) || n < 0 || n > 19) return;
        if (!owners[n]) owners[n] = [];
        owners[n].push(p);
        if (owners[n].length > 1) conf.add(n);
      });
    });
    return { pinOwners: owners, conflicts: conf };
  }, [peripherals]);

  const renderGroup = (pins, title) => (
    <div className="flex items-center gap-[3px] flex-wrap">
      <span className="text-[8px] font-mono text-slate-500 mr-0.5 uppercase">{title}</span>
      {pins.map(pin => {
        const list = pinOwners[pin] || [];
        const conflict = conflicts.has(pin);
        const primary = list[0];
        const col = primary ? (PART_META[primary.type]?.color || '#94a3b8') : null;
        const isHov = list.some(x => x.id === hoveredId);
        return (
          <button
            key={pin} type="button"
            onMouseEnter={() => primary && onHover(primary.id)}
            onMouseLeave={() => onHover(null)}
            onClick={() => primary && onJump(primary.id)}
            title={list.length ? `${pinLabel(pin)} → ${list.map(x => x.name).join(', ')}${conflict ? ' (CONFLICT!)' : ''}` : `${pinLabel(pin)} (free)`}
            className={`px-1 h-4 rounded-[3px] text-[8px] font-mono border transition-all flex items-center justify-center ${
              conflict ? 'bg-rose-500/30 border-rose-400 text-rose-100 animate-pulse'
                : list.length ? 'text-white font-bold'
                  : 'bg-[#05080f]/80 border-slate-800/80 text-slate-600'
            } ${isHov ? 'scale-110 ring-1 ring-white' : ''}`}
            style={list.length && !conflict ? { backgroundColor: `${col}2e`, borderColor: `${col}bb`, boxShadow: `0 0 6px ${col}55` } : undefined}
          >
            {pin >= 14 ? `A${pin - 14}` : pin}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="pt-1.5 border-t border-slate-800/70 space-y-1">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {renderGroup([0,1,2,3,4,5,6,7,8,9,10,11,12,13], 'DIG')}
        {renderGroup([14,15,16,17,18,19], 'ANA')}
      </div>
      {conflicts.size > 0 && (
        <div className="flex items-center gap-1 text-[9.5px] font-mono text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2 py-0.5">
          <AlertTriangle size={10} className="shrink-0" />
          <span>Pin conflict detected on: {[...conflicts].sort((a,b) => a - b).map(pinLabel).join(', ')}</span>
        </div>
      )}
    </div>
  );
};

const RobotBlueprint = ({ hardwareConfig, hoveredId, onHover, onJump, skin }) => {
  const w = Math.max(12, Number(hardwareConfig.baseLinkW) || 60);
  const h = Math.max(12, Number(hardwareConfig.baseLinkH) || 40);
  const parts = hardwareConfig.peripherals || [];
  const hoveredPart = useMemo(() => parts.find(p => p.id === hoveredId) || null, [parts, hoveredId]);

  const bounds = useMemo(() => {
    let minX = -w / 2 - 26, maxX = w / 2 + 26, minY = -h / 2 - 24, maxY = h / 2 + 24;
    parts.forEach(p => {
      const ox = Number(p.offsetX) || 0, oy = Number(p.offsetY) || 0;
      const pad = p.type === 'ultrasonic_sensor' || p.type === 'ir_led_sensor' ? 30 : 20;
      minX = Math.min(minX, ox - pad); maxX = Math.max(maxX, ox + pad);
      minY = Math.min(minY, oy - pad); maxY = Math.max(maxY, oy + pad);
    });
    const spanX = Math.max(110, maxX - minX), spanY = Math.max(76, maxY - minY);
    return { x: (minX + maxX - spanX) / 2, y: (minY + maxY - spanY) / 2, w: spanX, h: spanY };
  }, [w, h, parts]);

  const radarR = Math.max(w, h) * 0.72;

  return (
    <div className="avr-blueprint-panel relative rounded-lg border border-white/15 overflow-hidden h-[126px] w-full shrink-0 shadow-[inset_0_0_28px_rgba(0,0,0,.55)]">
      <div className="absolute top-1.5 left-2 flex items-center gap-1.5 pointer-events-none z-10">
        <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: skin.hex, boxShadow: `0 0 8px ${skin.hex}` }} />
        <span className="text-[8.5px] font-mono uppercase tracking-[0.18em] avr-accent-text opacity-90">CAD Schematic // Click part to focus</span>
      </div>
      {hoveredPart ? (
        <div className="absolute top-1.5 right-2 px-1.5 py-0.5 rounded bg-black/85 border border-white/25 text-[8.5px] font-mono avr-accent-text pointer-events-none z-10 avr-tabular">
          {hoveredPart.name} · ({hoveredPart.offsetX},{hoveredPart.offsetY}) · {hoveredPart.angle}°
        </div>
      ) : (
        <div className="absolute bottom-1 right-2 text-[8.5px] font-mono text-slate-400/80 pointer-events-none avr-tabular">
          {w}×{h} px · {parts.length} mounted
        </div>
      )}
      <svg viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`} className="w-full h-full" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="avrSweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={skin.hex} stopOpacity="0" />
            <stop offset="100%" stopColor={skin.hex} stopOpacity="0.22" />
          </linearGradient>
        </defs>
        <line x1={bounds.x} y1={0} x2={bounds.x + bounds.w} y2={0} stroke={skin.hex} strokeOpacity=".16" strokeWidth="0.6" strokeDasharray="3 3" />
        <line x1={0} y1={bounds.y} x2={0} y2={bounds.y + bounds.h} stroke={skin.hex} strokeOpacity=".16" strokeWidth="0.6" strokeDasharray="3 3" />
        <circle r={radarR} fill="none" stroke={skin.hex} strokeOpacity=".14" strokeWidth="0.7" strokeDasharray="2 4" />
        <g className="avr-radar-spin">
          <path d={`M0,0 L${radarR},0 A${radarR},${radarR} 0 0,0 ${radarR * 0.7},${-radarR * 0.7} Z`} fill="url(#avrSweep)" />
        </g>
        <text x={bounds.x + bounds.w - 11} y={-2.5} fontSize="5" fill={skin.hex} fillOpacity=".55" fontFamily="monospace">+X</text>
        <text x={2.5} y={bounds.y + bounds.h - 4} fontSize="5" fill={skin.hex} fillOpacity=".55" fontFamily="monospace">+Y</text>

        <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={Math.min(6, Math.min(w, h) * 0.12)} fill={hardwareConfig.baseLinkColor || '#334155'} fillOpacity=".9" stroke={skin.hex} strokeOpacity=".82" strokeWidth="1.25" />
        <line x1={0} y1={0} x2={w * 0.36} y2={0} stroke="#ffffff" strokeOpacity=".58" strokeWidth="1.15" strokeLinecap="round" />
        <polygon points={`${w * 0.36},-2.8 ${w * 0.45},0 ${w * 0.36},2.8`} fill="#ffffff" fillOpacity=".82" />
        <g stroke={skin.hex} strokeOpacity=".42" strokeWidth="0.55">
          <line x1={-w / 2} y1={h / 2 + 5} x2={w / 2} y2={h / 2 + 5} />
          <line x1={-w / 2} y1={h / 2 + 3} x2={-w / 2} y2={h / 2 + 7} />
          <line x1={w / 2} y1={h / 2 + 3} x2={w / 2} y2={h / 2 + 7} />
        </g>
        <text x={0} y={h / 2 + 11.5} textAnchor="middle" fontSize="5" fill={skin.hex} fillOpacity=".68" fontFamily="monospace">{w}px</text>

        {parts.map(p => {
          const col = p.color || PART_META[p.type]?.color || '#94a3b8';
          return (
            <g
              key={p.id} transform={`translate(${Number(p.offsetX) || 0},${Number(p.offsetY) || 0}) rotate(${Number(p.angle) || 0})`}
              onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)} onClick={() => onJump(p.id)}
              className="cursor-pointer"
            >
              {hoveredId === p.id && <circle r={13} fill={col} fillOpacity=".24" stroke={col} strokeWidth="1.1" strokeDasharray="2 2" />}
              {p.type === 'dc_motor' && <><rect x={-9} y={-4} width={18} height={8} rx={2} fill={col} stroke="#05080f" strokeWidth="1" /><line x1={-6} y1={0} x2={6} y2={0} stroke="#fff" strokeOpacity=".6" strokeWidth="0.8" /></>}
              {p.type === 'ultrasonic_sensor' && <><path d="M3,0 L26,-11 A26,26 0 0,1 26,11 Z" fill="rgba(251,113,133,.2)" stroke="rgba(251,113,133,.55)" strokeWidth="0.65" className="avr-sonar-cone" /><rect x={-3} y={-7} width={6} height={14} rx={1.5} fill={col} stroke="#05080f" strokeWidth="0.8" /><circle cx={3} cy={-3.5} r={2} fill="#f8fafc" /><circle cx={3} cy={3.5} r={2} fill="#f8fafc" /></>}
              {p.type === 'ir_led_sensor' && <><line x1={2} y1={0} x2={20} y2={0} stroke="rgba(192,132,252,.85)" strokeWidth="1.1" strokeDasharray="2 1.5" /><circle r={4.2} fill={col} stroke="#05080f" strokeWidth="0.8" /><circle cx={1.8} cy={0} r={1.6} fill="#f5d0fe" /></>}
              {p.type === 'grabber' && <g fill="none" stroke={col} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M-2,-4 L6,-6 L11,-2.5 M-2,4 L6,6 L11,2.5" /><rect x={-5} y={-4} width={4} height={8} rx={1} fill={col} stroke="none" /></g>}
              {p.type === 'rgb_sensor' && <><path d="M3,0 L16,-7 A16,16 0 0,1 16,7 Z" fill="rgba(251,191,36,.24)" /><rect x={-4} y={-4} width={8} height={8} rx={1.8} fill={col} stroke="#05080f" strokeWidth="0.8" /><circle cx={0} cy={-1.8} r={1} fill="#ef4444" /><circle cx={-1.6} cy={1.3} r={1} fill="#22c55e" /><circle cx={1.6} cy={1.3} r={1} fill="#3b82f6" /></>}
            </g>
          );
        })}
        <circle r={2} fill={skin.hex} />
      </svg>
    </div>
  );
};

const HardwareConfig = ({ hardwareConfig, updateBaseLink, updatePeripheral, removePeripheral, addPeripheral, uiRefs, skin }) => {
  const [selectedPeripheral, setSelectedPeripheral] = useState('dc_motor');
  const [hoveredId, setHoveredId] = useState(null);
  const cardRefs = useRef({});

  const jumpToPart = (id) => {
    setHoveredId(id);
    cardRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const pinSelect = (p, label, key, { analog, allowAlwaysOn, value = p[key] } = {}) => (
    <label key={key} className={CHIP_CLS}>
      <span className={`text-[9px] uppercase tracking-wider font-bold ${Number(value) >= 14 ? 'text-amber-400/90' : 'avr-accent-text opacity-90'}`}>{label}</span>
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
      <div className="avr-card rounded-xl p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-md avr-accent-pill border flex items-center justify-center"><Sliders size={12} /></div>
            <div>
              <div className="font-semibold text-white leading-tight">Robot Chassis</div>
              <div className="text-[8.5px] font-mono text-slate-500 uppercase tracking-[0.14em]">Live Kinematics + Pin Matrix</div>
            </div>
          </div>
          <div className="flex gap-2 items-center">
            <ColorSwatch value={hardwareConfig.baseLinkColor} onChange={v => updateBaseLink('baseLinkColor', v)} />
            <label className="inline-flex items-center gap-1"><span className="text-[9px] avr-accent-text font-mono font-bold">W</span><NumberInput value={hardwareConfig.baseLinkW} onChange={v => updateBaseLink('baseLinkW', v)} className="w-12" /></label>
            <label className="inline-flex items-center gap-1"><span className="text-[9px] avr-accent-text font-mono font-bold">H</span><NumberInput value={hardwareConfig.baseLinkH} onChange={v => updateBaseLink('baseLinkH', v)} className="w-12" /></label>
          </div>
        </div>
        <RobotBlueprint hardwareConfig={hardwareConfig} hoveredId={hoveredId} onHover={setHoveredId} onJump={jumpToPart} skin={skin} />
        <PinMatrixBar peripherals={hardwareConfig.peripherals} hoveredId={hoveredId} onHover={setHoveredId} onJump={jumpToPart} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Mounted Modules</span>
          <span className="text-[10px] font-mono px-1.5 py-[1px] rounded-full avr-accent-pill border avr-tabular">{hardwareConfig.peripherals.length}</span>
        </div>
        <div className="flex gap-1.5 items-center">
          <div className="flex items-center gap-1.5 avr-field rounded-md px-1.5 py-0.5">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: PART_META[selectedPeripheral]?.color || '#94a3b8' }} />
            <select value={selectedPeripheral} onChange={e => setSelectedPeripheral(e.target.value)} className="bg-transparent text-slate-100 text-[10.5px] font-mono outline-none cursor-pointer">{PART_OPTIONS}</select>
          </div>
          <button onClick={() => addPeripheral(selectedPeripheral)} className="avr-chamfer avr-accent-pill border px-2.5 py-1 font-semibold flex items-center gap-1 transition-all hover:brightness-125 active:scale-[0.96]">
            <Plus size={11} /> Mount
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {hardwareConfig.peripherals.length === 0 ? (
          <div className="py-6 text-center border border-dashed border-slate-800 rounded-lg text-slate-500">No peripherals mounted. Pick a part above and click <span className="avr-accent-text font-semibold">Mount</span>.</div>
        ) : hardwareConfig.peripherals.map(p => {
          const meta = PART_META[p.type] || { rail: 'bg-slate-500', badge: 'bg-slate-800 text-slate-300 border-slate-700', icon: Cpu };
          const PartIcon = meta.icon;
          return (
            <ItemCard
              key={p.id} cardRef={el => { if (el) cardRefs.current[p.id] = el; else delete cardRefs.current[p.id]; }}
              accentClass={meta.rail} name={p.name} color={p.color}
              highlighted={hoveredId === p.id} onMouseEnter={() => setHoveredId(p.id)} onMouseLeave={() => setHoveredId(null)}
              onName={v => updatePeripheral(p.id, 'name', v)} onColor={v => updatePeripheral(p.id, 'color', v)} onRemove={() => removePeripheral(p.id)}
              badge={
                <div className="flex items-center gap-1.5 shrink-0">
                  {p.type !== 'rgb_sensor' && (
                    <span className="w-3.5 h-3.5 rounded-full bg-[#03060c] border border-slate-800 flex items-center justify-center shadow-inner">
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
                <div className="flex items-center gap-1.5 ml-auto bg-[#04070e]/75 border border-slate-800/75 rounded-md px-1.5 py-0.5">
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

const ArenaMiniMap = ({ sceneEntities, getEntityPose, hoveredId, onHover, skin }) => {
  const layout = useMemo(() => {
    let minX = 0, maxX = 480, minY = 0, maxY = 260;
    const items = sceneEntities.map(e => {
      const pose = getEntityPose(e);
      const pad = Math.max(Number(e.w) || 20, Number(e.h) || 20);
      minX = Math.min(minX, pose.x - pad); maxX = Math.max(maxX, pose.x + pad);
      minY = Math.min(minY, pose.y - pad); maxY = Math.max(maxY, pose.y + pad);
      return { e, pose };
    });
    return { items, x: minX - 24, y: minY - 24, w: Math.max(120, maxX - minX + 48), h: Math.max(80, maxY - minY + 48) };
  }, [sceneEntities, getEntityPose]);

  if (!sceneEntities.length) return null;
  return (
    <div className="avr-blueprint-panel relative rounded-lg border border-white/15 overflow-hidden h-[84px] w-full shrink-0">
      <span className="absolute top-1 left-2 text-[8.5px] font-mono uppercase tracking-[0.16em] avr-accent-text opacity-85 pointer-events-none z-10">Sector Minimap</span>
      <svg viewBox={`${layout.x} ${layout.y} ${layout.w} ${layout.h}`} className="w-full h-full" preserveAspectRatio="xMidYMid meet">
        {layout.items.map(({ e, pose }) => {
          const active = hoveredId === e.id;
          return (
            <g key={e.id} transform={`translate(${pose.x},${pose.y}) rotate(${pose.angleDeg})`} onMouseEnter={() => onHover(e.id)} onMouseLeave={() => onHover(null)} className="cursor-pointer">
              <rect
                x={-(Number(e.w) || 20) / 2} y={-(Number(e.h) || 20) / 2}
                width={Number(e.w) || 20} height={Number(e.h) || 20} rx={2}
                fill={e.color || '#a855f7'} fillOpacity={active ? 0.9 : 0.55}
                stroke={active ? '#fff' : e.isStatic ? '#94a3b8' : skin.hex}
                strokeWidth={active ? 3 : 1.5}
                strokeDasharray={e.isStatic ? '4 2' : undefined}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

const EnvironmentConfig = ({ sceneEntities, addSceneEntity, removeSceneEntity, updateSceneEntity, getEntityPose, uiRefs, skin }) => {
  const [hoveredId, setHoveredId] = useState(null);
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
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 mr-1">Arena Bodies</span>
          <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/80 avr-tabular">{staticCount} STATIC</span>
          <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 avr-tabular">{sceneEntities.length - staticCount} DYN</span>
          {graspCount > 0 && <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded avr-accent-pill border avr-tabular">{graspCount} GRASP</span>}
        </div>
        <button onClick={addSceneEntity} className="avr-chamfer px-2.5 py-1 bg-gradient-to-r from-purple-500/30 to-indigo-500/30 hover:from-purple-500/45 hover:to-indigo-500/45 text-purple-100 border border-purple-400/40 font-semibold flex items-center gap-1.5 transition-all active:scale-[0.96]">
          <Box size={11} /> Spawn Body
        </button>
      </div>

      <ArenaMiniMap sceneEntities={sceneEntities} getEntityPose={getEntityPose} hoveredId={hoveredId} onHover={setHoveredId} skin={skin} />

      {sceneEntities.length === 0 ? (
        <div className="py-8 px-4 text-center border border-dashed border-slate-800 rounded-xl bg-black/30 space-y-2">
          <div className="w-10 h-10 rounded-xl mx-auto bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-300"><Box size={18} /></div>
          <div className="text-slate-200 font-semibold">Sector clear</div>
          <div className="text-[10px] text-slate-500 max-w-[260px] mx-auto">Spawn static walls for sonar navigation or graspable blocks for gripper missions.</div>
          <button onClick={addSceneEntity} className="avr-chamfer mt-1 inline-flex items-center gap-1.5 px-3 py-1 bg-purple-500/20 hover:bg-purple-500/35 text-purple-100 border border-purple-500/40 font-medium transition-colors"><Plus size={11} /> Spawn First Object</button>
        </div>
      ) : (
        <div className="space-y-2">
          {sceneEntities.map(e => {
            const pose = getEntityPose(e);
            return (
              <ItemCard
                key={e.id} accentColor={e.color || '#a855f7'} name={e.name} color={e.color}
                highlighted={hoveredId === e.id} onMouseEnter={() => setHoveredId(e.id)} onMouseLeave={() => setHoveredId(null)}
                onName={v => updateSceneEntity(e.id, 'name', v)} onColor={v => updateSceneEntity(e.id, 'color', v)} onRemove={() => removeSceneEntity(e.id)}
                badge={
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${e.isStatic ? 'bg-slate-800/90 text-slate-300 border-slate-700' : 'bg-purple-500/15 text-purple-300 border-purple-500/35'}`}>{e.isStatic ? 'STATIC' : 'DYNAMIC'}</span>
                    {!e.isStatic && e.isGraspable && <span className="text-[8.5px] font-mono font-bold px-1 py-0.5 rounded avr-accent-pill border">GRASP</span>}
                  </div>
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-1.5 bg-[#04070e]/75 border border-slate-800/75 rounded-md px-1.5 py-0.5">
                      <label className="inline-flex items-center gap-0.5"><span className="text-[9px] text-slate-500 font-mono font-bold">W</span><NumberInput bare value={e.w} onChange={v => updateSceneEntity(e.id, 'w', v)} className="w-9" /></label>
                      <label className="inline-flex items-center gap-0.5"><span className="text-[9px] text-slate-500 font-mono font-bold">H</span><NumberInput bare value={e.h} onChange={v => updateSceneEntity(e.id, 'h', v)} className="w-9" /></label>
                    </div>
                    <TogglePill checked={e.isStatic} onChange={ev => updateSceneEntity(e.id, 'isStatic', ev.target.checked)} label="Static" />
                    <TogglePill disabled={e.isStatic} checked={!e.isStatic && e.isGraspable} onChange={ev => updateSceneEntity(e.id, 'isGraspable', ev.target.checked)} label="Graspable" />
                  </div>
                  <div className="flex items-center gap-1.5 bg-[#04070e]/75 border border-slate-800/75 rounded-md px-1.5 py-0.5">
                    {[['X', 'x', 'x', Math.round(pose.x)], ['Y', 'y', 'y', Math.round(pose.y)], ['°', 'ang', 'angle', pose.angleDeg.toFixed(2)]].map(([label, prefix, key, val]) => (
                      <label key={key} className="inline-flex items-center gap-0.5">
                        <span className="text-[9px] text-slate-500 font-mono font-bold">{label}</span>
                        <input
                          ref={el => { if (el) uiRefs.current.arena[`${prefix}-${e.id}`] = el; else delete uiRefs.current.arena[`${prefix}-${e.id}`]; }}
                          type="text" inputMode="decimal" defaultValue={val}
                          onFocus={ev => { ev.target.dataset.focusVal = ev.target.value; }}
                          onBlur={ev => commitScenePoseField(ev.target, e, key)}
                          onKeyDown={ev => { if (ev.key === 'Enter') { delete ev.currentTarget.dataset.focusVal; ev.currentTarget.blur(); } }}
                          className="bg-transparent text-slate-100 text-[10.5px] font-mono text-center outline-none avr-tabular w-11 focus:text-white"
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

const OdometryConfig = ({ poseInputs, setPoseInputs, onApplyPoseOverride, uiRefs, skin }) => {
  const portbRef = useRef(null);
  const xRef = useRef(null);
  const yRef = useRef(null);
  const yawRef = useRef(null);
  const hexRef = useRef(null);
  const decRef = useRef(null);
  const ledRefs = useRef([]);
  const labelRefs = useRef([]);
  const needleRef = useRef(null);
  const trailCanvasRef = useRef(null);
  const trailPointsRef = useRef([]);
  const skinRef = useRef(skin);
  skinRef.current = skin;

  const drawTrail = useCallback(() => {
    const canvas = trailCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    const accent = skinRef.current.hex;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = `${accent}1f`; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
    ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.24, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.44, 0, Math.PI * 2); ctx.stroke();

    const pts = trailPointsRef.current;
    if (!pts.length) {
      ctx.fillStyle = `${accent}66`; ctx.font = '10px monospace'; ctx.textAlign = 'center';
      ctx.fillText('AWAITING ODOMETRY...', w / 2, h / 2 + 3);
      return;
    }

    let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].x < minX) minX = pts[i].x; if (pts[i].x > maxX) maxX = pts[i].x;
      if (pts[i].y < minY) minY = pts[i].y; if (pts[i].y > maxY) maxY = pts[i].y;
    }
    const pad = 20, span = Math.max(80, maxX - minX, maxY - minY);
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const scale = Math.min(w - pad * 2, h - pad * 2) / span;
    const mapX = (px) => w / 2 + (px - cx) * scale;
    const mapY = (py) => h / 2 + (py - cy) * scale;

    if (pts.length > 1) {
      ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.shadowColor = accent; ctx.shadowBlur = 8; ctx.strokeStyle = accent;
      ctx.beginPath();
      pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(mapX(pt.x), mapY(pt.y)) : ctx.lineTo(mapX(pt.x), mapY(pt.y))));
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    const head = pts[pts.length - 1];
    const hx = mapX(head.x), hy = mapY(head.y);
    const ang = ((parseFloat(yawRef.current?.textContent) || 0) * Math.PI) / 180;
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
    ctx.fillStyle = '#10b981'; ctx.shadowColor = '#10b981'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-4.5, -4); ctx.lineTo(-2.5, 0); ctx.lineTo(-4.5, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }, []);

  useEffect(() => { drawTrail(); }, [skin, drawTrail]);

  useEffect(() => {
    const syncPortB = () => {
      if (!portbRef.current) return;
      const txt = (portbRef.current.textContent || '').trim();
      const cleaned = txt.replace(/[^01]/g, '');
      const bits = /^0x[0-9a-f]+$/i.test(txt) ? parseInt(txt, 16).toString(2).padStart(8, '0').slice(-8) : (cleaned ? cleaned.padStart(8, '0').slice(-8) : '00000000');
      const num = parseInt(bits, 2) || 0;
      if (hexRef.current) hexRef.current.textContent = `0x${num.toString(16).toUpperCase().padStart(2, '0')}`;
      if (decRef.current) decRef.current.textContent = String(num);
      for (let i = 0; i < 8; i++) {
        const on = bits[i] === '1' ? '1' : '0';
        if (ledRefs.current[i]) ledRefs.current[i].dataset.on = on;
        if (labelRefs.current[i]) labelRefs.current[i].dataset.on = on;
      }
    };
    const syncPose = () => {
      const yVal = parseFloat(yawRef.current?.textContent);
      if (needleRef.current) needleRef.current.style.transform = `rotate(${Number.isFinite(yVal) ? yVal : 0}deg)`;
      const px = parseFloat(xRef.current?.textContent);
      const py = parseFloat(yRef.current?.textContent);
      if (Number.isFinite(px) && Number.isFinite(py)) {
        const pts = trailPointsRef.current;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(px - last.x, py - last.y) >= 1.5) {
          pts.push({ x: px, y: py });
          if (pts.length > 260) pts.shift();
        }
      }
      drawTrail();
    };
    syncPortB(); syncPose();
    const o1 = new MutationObserver(syncPortB);
    const o2 = new MutationObserver(syncPose);
    if (portbRef.current) o1.observe(portbRef.current, { childList: true, characterData: true, subtree: true });
    [xRef.current, yRef.current, yawRef.current].forEach(el => el && o2.observe(el, { childList: true, characterData: true, subtree: true }));
    return () => { o1.disconnect(); o2.disconnect(); };
  }, [drawTrail]);

  return (
    <div className="space-y-2.5 text-[11px]">
      <div className="grid grid-cols-[1.4fr_1fr] gap-2">
        <div className="avr-card rounded-xl p-2 relative overflow-hidden">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[9px] font-mono font-bold uppercase tracking-[0.14em] avr-accent-text">Trajectory Radar</span>
            <button onClick={() => { trailPointsRef.current = []; drawTrail(); }} className="text-[8.5px] font-mono px-1.5 rounded bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition-colors">CLR</button>
          </div>
          <canvas ref={trailCanvasRef} width={280} height={112} className="w-full h-[94px] rounded-md bg-[#03060c] border border-white/10 block" />
        </div>

        <div className="avr-card rounded-xl p-2 flex flex-col items-center justify-between">
          <div className="w-full flex items-center justify-between">
            <span className="text-[9px] font-mono font-bold uppercase tracking-[0.14em] text-slate-400">Gyro</span>
            <div className="flex items-baseline gap-0.5 font-mono">
              <span ref={el => { yawRef.current = el; if (el) uiRefs.current.hud.yaw = el; else delete uiRefs.current.hud.yaw; }} className="text-xs font-bold text-emerald-300 avr-tabular">0.00</span>
              <span className="text-[9px] text-emerald-400/75">°</span>
            </div>
          </div>
          <svg viewBox="0 0 80 80" className="w-[84px] h-[84px]">
            <circle cx="40" cy="40" r="35" fill="#040810" stroke={skin.hex} strokeOpacity=".35" strokeWidth="1.2" />
            <circle cx="40" cy="40" r="27" fill="none" stroke="rgba(148,163,184,.16)" strokeWidth="1" strokeDasharray="2 4" />
            <path d="M40 7v5M73 40h-5M40 73v-5M7 40h5" stroke={skin.hex} strokeOpacity=".65" strokeWidth="1.4" strokeLinecap="round" />
            <text x="40" y="18" textAnchor="middle" fontSize="6" fill="rgba(148,163,184,.7)" fontFamily="monospace">270</text>
            <text x="64" y="42" textAnchor="middle" fontSize="6" fill="#34d399" fontFamily="monospace">0°</text>
            <text x="40" y="66" textAnchor="middle" fontSize="6" fill="rgba(148,163,184,.7)" fontFamily="monospace">90</text>
            <g ref={needleRef} style={{ transformOrigin: '40px 40px', transition: 'transform 55ms linear' }}>
              <polygon points="68,40 37,33 41,40 37,47" fill="#10b981" />
              <polygon points="15,40 38,35 38,45" fill="rgba(148,163,184,.38)" />
            </g>
            <circle cx="40" cy="40" r="3.6" fill="#f8fafc" />
          </svg>
        </div>
      </div>

      <div className="avr-card rounded-xl p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5"><Zap size={12} className="avr-accent-text" /><span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-200">PORTB Register</span></div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] avr-tabular">
            <span ref={hexRef} className="px-1.5 py-0.5 rounded bg-black/70 border border-slate-800 text-amber-300">0x00</span>
            <span ref={decRef} className="px-1.5 py-0.5 rounded bg-black/70 border border-slate-800 text-slate-300">0</span>
            <span ref={el => { portbRef.current = el; if (el) uiRefs.current.hud.portb = el; else delete uiRefs.current.hud.portb; }} className="avr-accent-pill border font-bold tracking-[0.18em] px-2 py-0.5 rounded">00000000</span>
          </div>
        </div>
        <div className="grid grid-cols-8 gap-1.5">
          {[7,6,5,4,3,2,1,0].map((bit, i) => (
            <div key={bit} className="flex flex-col items-center gap-1">
              <div ref={el => { ledRefs.current[i] = el; }} data-on="0" className="avr-bit-led" />
              <span ref={el => { labelRefs.current[i] = el; }} data-on="0" className="avr-bit-label text-[8.5px] font-mono text-slate-500">PB{bit}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="avr-card rounded-xl p-2.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-3 font-mono text-[11px]">
            <span className="text-slate-400">X:<span ref={el => { xRef.current = el; if (el) uiRefs.current.hud.x = el; else delete uiRefs.current.hud.x; }} className="ml-1 font-bold text-white avr-tabular">0</span></span>
            <span className="text-slate-400">Y:<span ref={el => { yRef.current = el; if (el) uiRefs.current.hud.y = el; else delete uiRefs.current.hud.y; }} className="ml-1 font-bold text-white avr-tabular">0</span></span>
          </div>
          <div className="flex items-center gap-1">
            {[0, 45, 90, 180, -90].map(deg => (
              <button key={deg} type="button" onClick={() => setPoseInputs(prev => ({ ...prev, yaw: String(deg) }))} className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-black/60 hover:bg-white/10 text-slate-400 hover:text-white border border-slate-800 transition-colors">{deg}°</button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[['X (px)', 'x'], ['Y (px)', 'y'], ['Yaw (°)', 'yaw']].map(([label, key]) => (
            <label key={key} className="space-y-0.5 block">
              <span className="text-[9px] text-slate-400 font-mono uppercase tracking-wider block">{label}</span>
              <input type="text" inputMode="decimal" value={poseInputs[key]} onChange={e => setPoseInputs(prev => ({ ...prev, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') onApplyPoseOverride(); }} className={`${INPUT_CLS} w-full py-1 text-xs`} />
            </label>
          ))}
        </div>
        <button onClick={onApplyPoseOverride} className="avr-chamfer avr-accent-pill border w-full py-1.5 font-semibold tracking-wider uppercase text-[10.5px] transition-all hover:brightness-125 active:scale-[0.98]">
          Commit Pose Override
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

  const [skinId, setSkinId] = useState(() => { const s = safeGetLS('avr-skin', 'cyan'); return SKINS[s] ? s : 'cyan'; });
  const [sfxOn, setSfxOn] = useState(() => safeGetLS('avr-sfx', '0') === '1');
  const [activeTab, setActiveTab] = useState('hardware');
  const [leftWidth, setLeftWidth] = useState(50);
  const [editorHeight, setEditorHeight] = useState(64);
  const [canvasHeight, setCanvasHeight] = useState(58);
  const [dragCursor, setDragCursor] = useState(null);
  const [renamingTabId, setRenamingTabId] = useState(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [gridTheme, setGridTheme] = useState('light');
  const [scanFx, setScanFx] = useState(false);
  const [logFilter, setLogFilter] = useState('all');
  const [logQuery, setLogQuery] = useState('');
  const [consoleMode, setConsoleMode] = useState('split');
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [copiedUart, setCopiedUart] = useState(false);
  const [maximizedPane, setMaximizedPane] = useState(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [runPulseKey, setRunPulseKey] = useState(0);

  const dragCleanupRef = useRef(null);
  const renameInputRef = useRef(null);
  const skipBlurCommitRef = useRef(false);
  const runStartRef = useRef(null);
  const rxLedRef = useRef(null);
  const rxBytesRef = useRef(null);
  const rxTimerRef = useRef(null);

  const skin = SKINS[skinId] || SKINS.cyan;

  useEffect(() => () => { dragCleanupRef.current?.(true); clearTimeout(rxTimerRef.current); }, []);
  useEffect(() => { safeSetLS('avr-skin', skinId); }, [skinId]);
  useEffect(() => { safeSetLS('avr-sfx', sfxOn ? '1' : '0'); }, [sfxOn]);

  useEffect(() => {
    if (!isRunning) { runStartRef.current = null; return; }
    runStartRef.current = Date.now();
    setElapsedMs(0);
    setRunPulseKey(k => k + 1);
    const id = setInterval(() => { if (runStartRef.current) setElapsedMs(Date.now() - runStartRef.current); }, 100);
    return () => clearInterval(id);
  }, [isRunning]);

  useEffect(() => {
    const el = uartConsoleRef?.current;
    if (!el) return;
    const syncRx = () => {
      const len = (el.textContent || '').length;
      if (rxBytesRef.current) rxBytesRef.current.textContent = formatBytes(len);
      if (len > 0 && rxLedRef.current) {
        rxLedRef.current.dataset.flash = '1';
        clearTimeout(rxTimerRef.current);
        rxTimerRef.current = setTimeout(() => { if (rxLedRef.current) rxLedRef.current.dataset.flash = '0'; }, 140);
      }
    };
    syncRx();
    const obs = new MutationObserver(syncRx);
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    return () => obs.disconnect();
  }, [uartConsoleRef]);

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
  const visibleLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return runtimeLogs.filter(l => {
      if (logFilter === 'errors' && !(l.includes('Error') || l.includes('failed') || l.includes('FATAL') || l.includes('Warning'))) return false;
      if (q && !l.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [runtimeLogs, logFilter, logQuery]);

  const codeStats = useMemo(() => {
    const c = currentTab?.content || '';
    const fns = (c.match(/\b(?:void|int|float|double|bool|char|long|byte|uint\d+_t)\s+[A-Za-z_]\w*\s*\(/g) || []).length;
    return { lines: c ? c.split('\n').length : 0, chars: c.length, fns };
  }, [currentTab?.content]);

  const isEditorMax = maximizedPane === 'editor';
  const isViewportMax = maximizedPane === 'viewport';
  const sceneGridClass = environmentMap ? 'bg-zinc-100' : gridTheme === 'blueprint' ? 'avr-grid-blueprint' : gridTheme === 'dark' ? 'avr-grid-dark' : gridTheme === 'void' ? 'avr-grid-void' : 'avr-grid-light';

  return (
    <div data-skin={skinId} className={`dark avr-root flex flex-col h-screen w-screen font-sans antialiased overflow-hidden ${dragCursor ? 'select-none' : ''}`}>
      <style>{CUSTOM_STYLES}</style>
      {dragCursor && <div className="fixed inset-0 z-[9999]" style={{ cursor: dragCursor }} />}

      <header className="avr-header h-12 flex items-center px-3 gap-2.5 shrink-0 text-[11px] z-20">
        <div className="flex items-center gap-2.5 pr-3 border-r border-slate-800/90 shrink-0">
          <AvrCoreLogo isRunning={isRunning} skin={skin} />
          <div className="hidden sm:flex flex-col leading-none">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold tracking-[0.04em] text-white text-[13px]">AVR STUDIO</span>
              <span className="avr-accent-pill border text-[8.5px] font-mono font-bold px-1.5 py-[1px] rounded">MK-II</span>
            </div>
            <span className="text-[8.5px] font-mono text-slate-400 mt-0.5 tracking-[0.14em]">ATMEGA328P · 16MHZ</span>
          </div>
          <div className={`ml-0.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border ${isRunning ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/45 shadow-[0_0_16px_rgba(16,185,129,.28)]' : 'bg-black/45 text-slate-400 border-slate-800'}`}>
            <span className="relative flex w-2 h-2">
              {isRunning && <span className="avr-ping absolute inset-0 rounded-full bg-emerald-400" />}
              <span className={`relative w-2 h-2 rounded-full ${isRunning ? 'bg-emerald-400' : 'bg-slate-600'}`} />
            </span>
            <SignalPulse active={isRunning} />
            <span>{isRunning ? 'LIVE' : 'IDLE'}</span>
            {isRunning && <span className="text-emerald-200 avr-tabular pl-1 border-l border-emerald-500/35">{formatDuration(elapsedMs)}</span>}
          </div>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black/55 border border-white/10 shrink-0">
          <button
            onClick={() => { playTone(sfxOn, 'launch'); onUpload(); }}
            disabled={isRunning}
            className={`avr-chamfer ${BTN_CLS} px-3.5 ${isRunning ? 'bg-slate-900/80 text-slate-600 cursor-not-allowed' : 'avr-btn-launch text-white font-bold tracking-wide'}`}
          >
            <Play size={11} fill="currentColor" /> LAUNCH<span className="hidden xl:inline">&nbsp;CODE</span>
          </button>
          <button onClick={() => { playTone(sfxOn, 'stop'); onStop(); }} title="Stop simulation" className={`${BTN_CLS} hover:bg-amber-500/15 text-slate-300 hover:text-amber-300`}><Square size={10} fill="currentColor" className="text-amber-400" /> Halt</button>
          <button onClick={() => { playTone(sfxOn, 'reset'); onReset(); }} title="Reset robot & arena" className={`${BTN_CLS} hover:bg-white/10 text-slate-300 hover:text-white`}><RotateCcw size={11} className="avr-accent-text" /> Reset</button>
        </div>

        <div className="flex-1 min-w-0" />

        <div className="hidden md:flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/55 border border-white/10" title="Switch cockpit theme">
            {Object.values(SKINS).map(s => (
              <button
                key={s.id} type="button"
                onClick={() => { playTone(sfxOn, 'tick'); setSkinId(s.id); }}
                title={`${s.label} theme`}
                className={`w-3 h-3 rounded-full transition-all ${skinId === s.id ? 'scale-125 ring-2 ring-white/80' : 'opacity-55 hover:opacity-100 hover:scale-110'}`}
                style={{ backgroundColor: s.dot, boxShadow: skinId === s.id ? `0 0 10px ${s.dot}` : undefined }}
              />
            ))}
          </div>
          <button
            type="button" onClick={() => { const next = !sfxOn; setSfxOn(next); if (next) playTone(true, 'tick'); }}
            title={sfxOn ? 'Mute UI synth SFX' : 'Enable UI synth SFX'}
            className={`p-1.5 rounded-md border transition-colors ${sfxOn ? 'avr-accent-pill' : 'bg-black/45 border-slate-800 text-slate-500 hover:text-slate-300'}`}
          >
            {sfxOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <label className={`cursor-pointer ${BTN_CLS} bg-black/50 hover:bg-white/10 text-slate-200 border border-slate-800 hover:border-white/25`}>
            <Upload size={11} className="avr-accent-text" /> <span className="hidden sm:inline">Import</span>
            <input type="file" accept=".json,.zip" className="hidden" onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.name.toLowerCase().endsWith('.zip')) onImportProject(e); else onImportWorkspaceConfig(e);
            }} />
          </label>
          <button onClick={onExportProject} className={`${BTN_CLS} bg-black/50 hover:bg-white/10 text-slate-200 border border-slate-800 hover:border-white/25`}><Download size={11} className="text-indigo-400" /> <span className="hidden sm:inline">Export</span></button>
          <button onClick={onRestoreDefaults} title="Restore defaults" className={`${BTN_CLS} bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30`}><RefreshCcw size={11} /> <span className="hidden lg:inline">Defaults</span></button>
        </div>

        <div className="avr-energy-bar" data-live={isRunning ? '1' : '0'} />
      </header>

      <main className="flex-1 flex overflow-hidden min-h-0">
        <div style={{ width: isEditorMax ? '100%' : isViewportMax ? '0%' : `${leftWidth}%` }} className={`flex flex-col overflow-hidden min-w-0 ${isViewportMax ? 'hidden' : ''}`}>
          <div style={{ height: isEditorMax ? '100%' : `${editorHeight}%` }} className="flex flex-col overflow-hidden bg-black/40 min-h-0">
            <div className="flex items-center bg-black/60 border-b border-white/10 text-[11px] shrink-0">
              <div className="flex-1 flex items-center overflow-x-auto avr-no-scrollbar min-w-0">
                {tabs.map(tab => {
                  const isActive = tab.id === currentTab.id, isRenaming = renamingTabId === tab.id;
                  return (
                    <div
                      key={tab.id} onClick={() => { playTone(sfxOn, 'tick'); onSelectTab(tab.id); }} onDoubleClick={(e) => startRename(tab, e)} title="Double-click to rename"
                      className={`group relative flex items-center gap-1.5 px-3 py-1.5 cursor-pointer border-r border-white/10 select-none transition-all shrink-0 ${isActive ? 'bg-white/[0.04] text-white font-semibold' : 'text-slate-400 hover:bg-white/[0.025] hover:text-slate-200'}`}
                    >
                      {isActive && <span className="avr-tab-bar absolute top-0 left-0 right-0 h-[2px]" />}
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
                          className="avr-field rounded px-1 py-0 text-[11px] w-28 font-mono"
                        />
                      ) : <span className="truncate max-w-[140px]">{tab.name}</span>}
                      {!isRenaming && (
                        <div className="flex items-center gap-0.5 ml-0.5">
                          <button onClick={(e) => startRename(tab, e)} title="Rename file" className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-500 hover:text-white transition-opacity"><Pencil size={10} /></button>
                          {tabs.length > 1 && <button onClick={(e) => { e.stopPropagation(); onCloseTab(tab.id); }} title="Close tab" className="opacity-60 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition-all"><X size={11} /></button>}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button onClick={onAddTab} title="New sketch tab" className="px-2.5 py-1.5 text-slate-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"><Plus size={13} /></button>
              </div>
              <button onClick={() => setMaximizedPane(isEditorMax ? null : 'editor')} title={isEditorMax ? 'Exit focus (Esc)' : 'Maximize editor'} className="px-2.5 py-1.5 text-slate-400 hover:text-white border-l border-white/10 transition-colors shrink-0">
                {isEditorMax ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            </div>

            <div className="flex-1 min-h-0">
              <Editor
                height="100%" defaultLanguage="cpp" path={currentTab.id} theme={skin.monaco} beforeMount={defineAvrThemes}
                value={currentTab.content} onChange={onEditorChange}
                options={{ minimap: { enabled: false }, fontSize: 12.5, fontFamily: "'JetBrains Mono','Fira Code',ui-monospace,monospace", fontLigatures: true, lineNumbers: 'on', padding: { top: 10, bottom: 10 }, scrollBeyondLastLine: false, renderLineHighlight: 'all', cursorBlinking: 'expand', smoothScrolling: true, bracketPairColorization: { enabled: true } }}
              />
            </div>

            <div className="h-5 px-2.5 bg-black/65 border-t border-white/10 flex items-center justify-between text-[9.5px] font-mono text-slate-400 shrink-0 select-none">
              <div className="flex items-center gap-3 min-w-0 avr-tabular">
                <span className="avr-accent-text font-semibold truncate">{currentTab.name}</span>
                <span>{codeStats.lines} ln</span>
                <span className="hidden sm:inline">{codeStats.fns} fn</span>
                <span className="hidden md:inline text-slate-500">{codeStats.chars} ch</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="hidden sm:inline text-slate-500">{skin.label}</span>
                <span>C++ / AVR</span>
                <span className={isRunning ? 'text-emerald-400 font-bold' : 'text-slate-500'}>{isRunning ? '● MCU ACTIVE' : '○ READY'}</span>
              </div>
            </div>
          </div>

          {!isEditorMax && <Resizer onMouseDown={(e) => handleDrag(e, setEditorHeight, false)} />}

          <div className={`flex-1 flex overflow-hidden bg-[#04070e] text-[11px] font-mono min-h-0 ${isEditorMax ? 'hidden' : ''}`}>
            <div className={`${consoleMode === 'serial' ? 'hidden' : consoleMode === 'output' ? 'w-full' : 'w-1/2 border-r border-white/10'} flex flex-col min-w-0`}>
              <div className="h-7 px-2 bg-black/65 border-b border-white/10 font-sans flex items-center justify-between gap-1 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Terminal size={11} className="avr-accent-text shrink-0" />
                  <span className="font-semibold text-slate-200">Output</span>
                  <button onClick={() => setLogFilter(f => (f === 'all' ? 'errors' : 'all'))} title="Filter issues" className={`text-[8.5px] font-mono px-1.5 py-[1px] rounded border shrink-0 ${logFilter === 'errors' ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' : errorCount > 0 ? 'bg-rose-500/10 text-rose-400 border-rose-500/25' : 'bg-slate-900 text-slate-400 border-slate-800'}`}>
                    {logFilter === 'errors' ? `ISSUES:${visibleLogs.length}` : errorCount > 0 ? `${errorCount} ERR` : runtimeLogs.length}
                  </button>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <label className="hidden sm:flex items-center gap-1 bg-black/60 border border-slate-800 rounded px-1 py-[1px] focus-within:border-white/30">
                    <Search size={9} className="text-slate-500" />
                    <input value={logQuery} onChange={e => setLogQuery(e.target.value)} placeholder="filter" className="bg-transparent w-12 text-[9.5px] font-mono text-slate-200 placeholder-slate-600 outline-none" />
                  </label>
                  <button onClick={() => copyText(runtimeLogs.join('\n'), setCopiedLogs)} title="Copy logs" className="p-1 rounded text-slate-500 hover:text-white">{copiedLogs ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}</button>
                  <button onClick={onClearLogs} className="text-[9.5px] px-1 rounded text-slate-500 hover:text-white">Clr</button>
                  <button onClick={() => setConsoleMode(m => (m === 'output' ? 'split' : 'output'))} title="Toggle expand" className="p-0.5 rounded text-slate-500 hover:text-white">{consoleMode === 'output' ? <Minimize2 size={10} /> : <Maximize2 size={10} />}</button>
                </div>
              </div>
              <div ref={runtimeLogRef} className="avr-scroll flex-1 p-2 overflow-y-auto space-y-1 leading-relaxed text-[10.5px]">
                {visibleLogs.length === 0 ? (
                  <div className="text-slate-600 italic">{logQuery || logFilter === 'errors' ? '// no matching log entries' : '// ready for build output...'}</div>
                ) : visibleLogs.map((log, i) => {
                  const isErr = log.includes('Error') || log.includes('failed') || log.includes('FATAL');
                  const isWarn = !isErr && log.includes('Warning');
                  const isOk = !isErr && !isWarn && log.includes('successful');
                  return (
                    <div key={i} className={`flex items-start gap-1.5 pl-1.5 border-l-2 ${isErr ? 'border-rose-500/85 text-rose-300 bg-rose-500/5 rounded-r py-0.5' : isWarn ? 'border-amber-500/85 text-amber-300 bg-amber-500/5 rounded-r py-0.5' : isOk ? 'border-emerald-500/85 text-emerald-300' : 'border-slate-800 text-slate-300'}`}>
                      <span className={`text-[8.5px] font-bold px-1 rounded mt-0.5 shrink-0 ${isErr ? 'bg-rose-500/20 text-rose-300' : isWarn ? 'bg-amber-500/20 text-amber-300' : isOk ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800/90 text-slate-500'}`}>{isErr ? 'ERR' : isWarn ? 'WRN' : isOk ? 'OK' : 'SYS'}</span>
                      <span className="break-words min-w-0">{log}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className={`${consoleMode === 'output' ? 'hidden' : consoleMode === 'serial' ? 'w-full' : 'w-1/2'} flex flex-col min-w-0`}>
              <div className="h-7 px-2 bg-black/65 border-b border-white/10 font-sans flex items-center justify-between gap-1 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Activity size={11} className={isRunning ? 'text-emerald-400 shrink-0' : 'text-emerald-700 shrink-0'} />
                  <span className="font-semibold text-slate-200">Serial</span>
                  <span className="text-[8.5px] px-1.5 py-[1px] rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 font-mono shrink-0">115200</span>
                  <span className="inline-flex items-center gap-1 text-[8.5px] font-mono text-slate-400 shrink-0">
                    <span ref={rxLedRef} data-flash="0" className="avr-rx-led w-1.5 h-1.5 rounded-full inline-block" />
                    <span ref={rxBytesRef} className="avr-tabular">0 B</span>
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => copyText(uartConsoleRef.current?.textContent || '', setCopiedUart)} title="Copy serial" className="p-1 rounded text-slate-500 hover:text-emerald-300">{copiedUart ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}</button>
                  <button onClick={() => { if (uartConsoleRef.current) uartConsoleRef.current.textContent = ''; }} className="text-[9.5px] px-1 rounded text-slate-500 hover:text-white">Clr</button>
                  <button onClick={() => setConsoleMode(m => (m === 'serial' ? 'split' : 'serial'))} title="Toggle expand" className="p-0.5 rounded text-slate-500 hover:text-white">{consoleMode === 'serial' ? <Minimize2 size={10} /> : <Maximize2 size={10} />}</button>
                </div>
              </div>
              <div ref={uartConsoleRef} className="avr-uart avr-scroll flex-1 p-2 overflow-y-auto whitespace-pre-wrap text-emerald-300/95 leading-relaxed text-[10.5px]" />
            </div>
          </div>
        </div>

        {!maximizedPane && <Resizer vertical onMouseDown={(e) => handleDrag(e, setLeftWidth, true)} />}

        <div style={{ width: isViewportMax ? '100%' : isEditorMax ? '0%' : undefined }} className={`flex-1 flex flex-col overflow-hidden min-w-0 ${isEditorMax ? 'hidden' : ''}`}>
          <div style={{ height: isViewportMax ? '100%' : `${canvasHeight}%` }} className={`flex flex-col overflow-hidden bg-black/50 min-h-0 relative ${isRunning ? 'avr-viewport-live' : ''}`}>
            <div className="h-8 flex items-center justify-between px-2.5 bg-black/65 border-b border-white/10 text-[11px] shrink-0 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Compass size={13} className={isRunning ? 'text-emerald-400 shrink-0' : 'avr-accent-text shrink-0'} />
                <span className="font-bold tracking-wide text-slate-100 truncate">Simulation Arena</span>
                <span className={`hidden sm:inline-flex text-[8.5px] font-mono px-1.5 py-[1px] rounded border shrink-0 ${isRunning ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' : 'bg-black/50 text-slate-500 border-slate-800'}`}>
                  {isRunning ? '● SIM::ONLINE' : 'STANDBY'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!environmentMap && (
                  <div className="flex items-center p-0.5 rounded-md bg-black/65 border border-slate-800" title="Arena grid surface">
                    {[
                      { id: 'light', icon: Sun, title: 'Drafting Light' },
                      { id: 'blueprint', icon: Grid, title: 'Blueprint CAD' },
                      { id: 'dark', icon: Moon, title: 'Cyber Lab' },
                      { id: 'void', icon: Crosshair, title: 'Void Studio' },
                    ].map(({ id, icon: Icon, title }) => (
                      <button key={id} onClick={() => setGridTheme(id)} title={title} className={`p-1 rounded transition-colors ${gridTheme === id ? 'avr-accent-pill border' : 'text-slate-500 hover:text-slate-200 border border-transparent'}`}><Icon size={10} /></button>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => setScanFx(v => !v)} title="Toggle CRT scanline overlay"
                  className={`hidden sm:inline-flex px-1.5 py-0.5 rounded text-[8.5px] font-mono border transition-colors ${scanFx ? 'avr-accent-pill' : 'bg-black/50 text-slate-500 border-slate-800 hover:text-slate-300'}`}
                >CRT</button>
                {environmentMap && (
                  <button onClick={onClearMap} className="px-2 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/35 flex items-center gap-1 transition-colors"><Trash2 size={10} /> Clear</button>
                )}
                <label className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 text-slate-200 border border-white/15 flex items-center gap-1.5 cursor-pointer transition-colors">
                  <ImagePlus size={11} className="avr-accent-text" /><span className="hidden sm:inline">Map</span>
                  <input type="file" accept="image/*" className="hidden" onChange={onImportMap} />
                </label>
                <button onClick={() => setMaximizedPane(isViewportMax ? null : 'viewport')} title={isViewportMax ? 'Exit focus (Esc)' : 'Maximize arena'} className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors">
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
              {scanFx && <div className="avr-scanlines pointer-events-none absolute inset-0 z-10" />}
              {isRunning && <div key={runPulseKey} className="avr-scan-beam pointer-events-none absolute inset-x-0 top-0 h-20 z-10" />}
              <div className="avr-ruler-x pointer-events-none absolute top-0 left-4 right-4 h-2 opacity-60 z-10" />
              <div className="avr-ruler-y pointer-events-none absolute left-0 top-4 bottom-4 w-2 opacity-60 z-10" />
              <div className="pointer-events-none absolute inset-2.5 z-10">
                <span className={`absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 ${isRunning ? 'border-emerald-400' : 'avr-reticle'}`} />
                <span className={`absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 ${isRunning ? 'border-emerald-400' : 'avr-reticle'}`} />
                <span className={`absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 ${isRunning ? 'border-emerald-400' : 'avr-reticle'}`} />
                <span className={`absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 ${isRunning ? 'border-emerald-400' : 'avr-reticle'}`} />
              </div>
              {environmentMap && (
                <div className="pointer-events-none absolute bottom-2.5 left-4 px-2 py-0.5 rounded bg-black/80 backdrop-blur-sm border border-white/20 text-[9px] font-mono avr-accent-text uppercase tracking-wider z-10">
                  Custom Map Loaded
                </div>
              )}
            </div>
          </div>

          {!isViewportMax && <Resizer onMouseDown={(e) => handleDrag(e, setCanvasHeight, false)} />}

          <div className={`flex-1 flex flex-col overflow-hidden bg-black/35 min-h-0 ${isViewportMax ? 'hidden' : ''}`}>
            <div className="flex items-center px-2 pt-1.5 gap-1 bg-black/60 border-b border-white/10 text-[11px] shrink-0">
              {CONFIG_TABS.map(({ id, label, icon: Icon }) => {
                const active = activeTab === id;
                const count = id === 'hardware' ? hardwareConfig.peripherals.length : id === 'environment' ? sceneEntities.length : null;
                return (
                  <button
                    key={id}
                    onClick={() => { playTone(sfxOn, 'tick'); setActiveTab(id); }}
                    className={`relative px-3 py-1.5 rounded-t-lg flex items-center gap-1.5 font-medium border-t border-x transition-all ${active ? 'bg-white/[0.04] text-white border-white/15 -mb-px pb-[7px]' : 'bg-transparent text-slate-400 hover:text-slate-200 border-transparent hover:bg-white/[0.025]'}`}
                  >
                    {active && <span className="avr-tab-bar absolute top-0 left-1 right-1 h-[2px] rounded-full" />}
                    <Icon size={12} className={active ? 'avr-accent-text' : 'text-slate-500'} />
                    <span>{label}</span>
                    {count !== null && <span className={`text-[9px] font-mono px-1.5 py-[1px] rounded-full avr-tabular ${active ? 'avr-accent-pill border' : 'bg-slate-800/80 text-slate-500'}`}>{count}</span>}
                  </button>
                );
              })}
            </div>
            <div className="avr-scroll flex-1 overflow-y-auto p-3">
              {activeTab === 'hardware' && <HardwareConfig hardwareConfig={hardwareConfig} updateBaseLink={updateBaseLink} updatePeripheral={updatePeripheral} removePeripheral={removePeripheral} addPeripheral={addPeripheral} uiRefs={uiRefs} skin={skin} />}
              {activeTab === 'environment' && <EnvironmentConfig sceneEntities={sceneEntities} addSceneEntity={addSceneEntity} removeSceneEntity={removeSceneEntity} updateSceneEntity={updateSceneEntity} getEntityPose={getEntityPose} uiRefs={uiRefs} skin={skin} />}
              {activeTab === 'odometry' && <OdometryConfig poseInputs={poseInputs} setPoseInputs={setPoseInputs} onApplyPoseOverride={onApplyPoseOverride} uiRefs={uiRefs} skin={skin} />}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}