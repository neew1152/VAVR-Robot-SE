import React, { useState, useRef, useEffect, useCallback } from 'react';
import Editor from '@monaco-editor/react';
import JSZip from 'jszip';
import { 
  Play, Square, RotateCcw, Download, Upload, 
  RefreshCcw, ImagePlus, Trash2, X, Box, Plus 
} from 'lucide-react';
import Matter from 'matter-js';
import { 
  CPU, avrInstruction, AVRTimer, timer0Config, timer1Config, timer2Config, 
  AVRUSART, usart0Config, AVRIOPort, portBConfig, portCConfig, portDConfig, PinState
} from 'avr8js'; 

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

const ADC_INTERRUPT = {
  address: 0x2a,
  flagRegister: 0x7a,
  flagMask: 0x10,
  enableRegister: 0x7a,
  enableMask: 0x08,
};

const TYPE_TAGS = {
  dc_motor: 'DC MOTOR',
  ir_led_sensor: 'IR LED SENSOR',
  ultrasonic_sensor: 'ULTRASONIC SENSOR',
  grabber: 'GRIPPER',
  rgb_sensor: 'RGB SENSOR'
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

const DEFAULT_WORKSPACE_CONFIG = {
  originX: 200,
  originY: 250,
  originYaw: 0,
  hardwareConfig: {
    baseLinkW: 50,
    baseLinkH: 30,
    baseLinkColor: DEFAULT_COLORS.base_link,
    peripherals: [
      {
        id: 'default_left_motor',
        type: 'dc_motor',
        name: 'Left Motor',
        pin: 9,
        directionPin: 7,
        offsetX: 0,
        offsetY: -18,
        angle: 0,
        color: DEFAULT_COLORS.dc_motor
      },
      {
        id: 'default_right_motor',
        type: 'dc_motor',
        name: 'Right Motor',
        pin: 10,
        directionPin: 4,
        offsetX: 0,
        offsetY: 18,
        angle: 0,
        color: DEFAULT_COLORS.dc_motor
      }
    ]
  },
  sceneEntities: [] 
};

const defaultSourceCode = `void setup() {\n\n}\n\nvoid loop() {\n\n}`;

const PIN_OPTIONS = [];
const ANALOG_PIN_OPTIONS = [];
for (let i = 0; i <= 19; i++) {
  let label = `D${i}`;
  if (i === 0) label = "D0 (RX)";
  else if (i === 1) label = "D1 (TX)";
  else if (i >= 14) label = `A${i - 14}`;
  PIN_OPTIONS.push(<option key={i} value={i}>{label}</option>);
  if (i >= 14) {
    ANALOG_PIN_OPTIONS.push(<option key={i} value={i}>{label}</option>);
  }
}

const PART_OPTIONS = [
  { value: 'dc_motor', label: 'DC Motor' },
  { value: 'ultrasonic_sensor', label: 'Ultrasonic Sensor' },
  { value: 'ir_led_sensor', label: 'IR LED Sensor' },
  { value: 'grabber', label: 'Gripper' },
  { value: 'rgb_sensor', label: 'RGB Sensor' }
].map(o => <option key={o.value} value={o.value}>{o.label}</option>);

// ==========================================
// 2. UTILITIES
// ==========================================
const safeStorageGet = (key) => {
  try {
    return localStorage.getItem(key);
  } catch (e) {
    return null;
  }
};

const safeStorageSet = (key, value) => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
};

const safeStorageRemove = (key) => {
  try {
    localStorage.removeItem(key);
    return true;
  } catch (e) {
    return false;
  }
};

const getUltrasonicMaxRange = (range) => {
  if (range === undefined || range === null || range === '') return 400;
  const num = Number(range);
  return Number.isFinite(num) ? Math.max(0, num) : 400;
};

const releaseEndEffectorState = (engine, state) => {
  if (!state) return;
  if (engine && state.constraints) {
    const constraints = Array.isArray(state.constraints)
      ? state.constraints
      : [state.constraints];
    constraints.forEach((constraint) => {
      Matter.World.remove(engine.world, constraint);
    });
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
      return { 
        ...DEFAULT_WORKSPACE_CONFIG, 
        ...parsed,
        hardwareConfig: { 
          ...DEFAULT_WORKSPACE_CONFIG.hardwareConfig, 
          ...hwConfig
        }
      };
    }
  } catch (e) {}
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
  return {
    x: String(Math.round(safeX)),
    y: String(Math.round(safeY)),
    yaw: deg.toFixed(2)
  };
};

let colorParseCtx = null;

const parseSerializedColor = (str) => {
  const hexMatch = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(str);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  }

  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(str);
  if (rgbMatch) {
    const clampByte = (n) => Math.max(0, Math.min(255, Math.round(Number(n))));
    const r = clampByte(rgbMatch[1]);
    const g = clampByte(rgbMatch[2]);
    const b = clampByte(rgbMatch[3]);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r, g, b };
    }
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
      c.width = 1;
      c.height = 1;
      colorParseCtx = c.getContext('2d');
    }
    if (colorParseCtx) {
      colorParseCtx.fillStyle = '#010203';
      colorParseCtx.fillStyle = trimmed;
      const normalized = colorParseCtx.fillStyle;
      if (normalized !== '#010203') {
        return parseSerializedColor(normalized);
      }
    }
  }

  return null;
};

const getOppositeColor = (color) => {
  const rgb = parseColorToRGB(color);
  if (!rgb) return '#000000';

  const r = 255 - rgb.r;
  const g = 255 - rgb.g;
  const b = 255 - rgb.b;

  if (Math.abs(r - 128) < 30 && Math.abs(g - 128) < 30 && Math.abs(b - 128) < 30) {
    return r > 128 ? '#000000' : '#ffffff';
  }

  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
};

const loadHex = (source, target) => {
  if (typeof source !== 'string') {
    throw new TypeError('HEX source must be a string.');
  }
  if (!(target instanceof Uint8Array)) {
    throw new TypeError('Flash target must be a Uint8Array.');
  }

  const image = new Uint8Array(target.length);
  image.fill(0xff);

  const written = new Uint8Array(target.length);
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);

  let baseAddress = 0;
  let eof = false;
  let dataBytes = 0;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) continue;

    const fail = (message) => {
      throw new Error(`HEX line ${index + 1}: ${message}`);
    };

    if (eof) fail('Unexpected content after EOF.');

    if (
      !line.startsWith(':') ||
      !/^[0-9a-fA-F]+$/.test(line.slice(1)) ||
      (line.length - 1) % 2 !== 0
    ) {
      fail('Invalid record syntax.');
    }

    const record = new Uint8Array((line.length - 1) / 2);

    for (let i = 0; i < record.length; i++) {
      record[i] = Number.parseInt(line.slice(1 + i * 2, 3 + i * 2), 16);
    }

    if (record.length < 5) fail('Record is too short.');

    const count = record[0];
    const address = record[1] * 256 + record[2];
    const type = record[3];

    if (record.length !== count + 5) {
      fail('Declared byte count does not match record length.');
    }

    let checksum = 0;
    for (const byte of record) checksum = (checksum + byte) & 0xff;
    if (checksum !== 0) fail('Checksum mismatch.');

    const data = record.subarray(4, 4 + count);

    const requireShape = (length) => {
      if (count !== length || address !== 0) {
        fail(`Invalid type ${type.toString(16).padStart(2, '0')} record.`);
      }
    };

    switch (type) {
      case 0x00: {
        if (address + count > 0x10000) {
          fail('Data record crosses a 64 KiB address boundary.');
        }

        const start = baseAddress + address;
        const end = start + count;

        if (start > target.length || end > target.length) {
          fail(`Data exceeds flash capacity (${target.length} bytes).`);
        }

        for (let i = 0; i < count; i++) {
          const destination = start + i;

          if (written[destination] && image[destination] !== data[i]) {
            fail(`Conflicting data at address 0x${destination.toString(16)}.`);
          }

          if (!written[destination]) dataBytes++;
          image[destination] = data[i];
          written[destination] = 1;
        }
        break;
      }

      case 0x01:
        requireShape(0);
        eof = true;
        break;

      case 0x02:
        requireShape(2);
        baseAddress = (data[0] * 256 + data[1]) * 16;
        break;

      case 0x04:
        requireShape(2);
        baseAddress = (data[0] * 256 + data[1]) * 65536;
        break;

      case 0x03:
      case 0x05:
        requireShape(4);
        break;

      default:
        fail(`Unsupported record type 0x${type.toString(16)}.`);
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

  if (pin >= 0 && pin <= 7) {
    return { port: io.portD, bit: pin, inputAddress: 0x29, ddrAddress: 0x2a };
  }
  if (pin >= 8 && pin <= 13) {
    return { port: io.portB, bit: pin - 8, inputAddress: 0x23, ddrAddress: 0x24 };
  }
  if (pin >= 14 && pin <= 19) {
    return { port: io.portC, bit: pin - 14, inputAddress: 0x26, ddrAddress: 0x27 };
  }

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
      high,
      lastEdgeCycle: cpu.cycles,
      lastRiseCycle: high ? cpu.cycles : null,
      lastFallCycle: high ? null : cpu.cycles,
      lastPeriod: 0,
      lastHighCycles: 0,
      hasNewPeriod: false,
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
          if (
            meter.lastRiseCycle !== null &&
            meter.lastFallCycle !== null &&
            meter.lastFallCycle >= meter.lastRiseCycle
          ) {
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
      meter.value = Math.max(
        0,
        Math.min(255, Math.round((meter.lastHighCycles / meter.lastPeriod) * 255))
      );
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
  if (!resolved) return false;

  return (
    cpu.readData(resolved.inputAddress) & (1 << resolved.bit)
  ) !== 0;
};

const isPinInput = (cpu, pin) => {
  const resolved = resolveArduinoPin(cpu, pin);
  if (!resolved) return false;
  return (cpu.data[resolved.ddrAddress] & (1 << resolved.bit)) === 0;
};

const getPinPWM = (cpu, pin) => {
  return gpioByCPU.get(cpu)?.meters.get(pin)?.value ?? 0;
};

const setExternalPin = (cpu, pin, isHigh, externalPinStates) => {
  const resolved = resolveArduinoPin(cpu, pin);
  if (!resolved) return;

  const high = Boolean(isHigh);

  if (externalPinStates) {
    externalPinStates[pin] = high;
  }

  resolved.port.setPin(resolved.bit, high);
};

const setCPUWriteHook = (cpu, addr, callback) => {
  if (typeof cpu.onWrite === 'function') {
    cpu.onWrite(addr, callback);
  } else {
    cpu.writeHooks[addr] = callback;
  }
};

const getOpticalControlPin = (part) => (
  part.ledPin !== undefined
    ? part.ledPin
    : (part.pin < 14 ? part.pin : -1)
);

const getOpticalLedIntensity = (cpu, part) => {
  const controlPin = getOpticalControlPin(part);
  if (controlPin === -1) return 1;

  const io = gpioByCPU.get(cpu);
  const meter = io?.meters.get(controlPin);
  const isDigitalHigh = getPinState(cpu, controlPin);

  if (meter && meter.lastPeriod > 0 && (cpu.cycles - meter.lastEdgeCycle) < PWM_IDLE_TIMEOUT_CYCLES) {
    return meter.value / 255.0;
  }

  if (meter && meter.lastPeriod === 0 && (cpu.cycles - meter.lastEdgeCycle) < PWM_IDLE_TIMEOUT_CYCLES) {
    return isDigitalHigh ? 1 : 0;
  }

  const pwmVal = getPinPWM(cpu, controlPin);
  return pwmVal > 0 ? (pwmVal / 255.0) : (isDigitalHigh ? 1 : 0);
};

// ==========================================
// 3. DRAWING HELPERS
// ==========================================
const renderOpticalBeam = (ctx, p, state, robot, oppColor, hexColor, mapPixelData, engine, validBodies, vOffX, vOffY) => {
  const intensity = state ? state.intensity : 0;
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);

  const spreadDeg = 45;
  const maxRange = 80;

  if (intensity > 0) {
    const halfSpreadRad = (spreadDeg / 2) * (Math.PI / 180);
    const numRays = 9;
    const beamPoints = [];

    const cosR = Math.cos(robot.angle);
    const sinR = Math.sin(robot.angle);

    const localX = p.offsetX - vOffX;
    const localY = p.offsetY - vOffY;

    for (let i = 0; i < numRays; i++) {
      const rayRelAngle = pAngleRad - halfSpreadRad + (spreadDeg * (Math.PI / 180) * (i / (numRays - 1)));
      const rayGlobalAngle = robot.angle + rayRelAngle;

      const tipGlobalX = robot.position.x + (localX * cosR) - (localY * sinR);
      const tipGlobalY = robot.position.y + (localX * sinR) + (localY * cosR);

      let hitDist = maxRange;
      let physicalHit = false;

      if (engine && validBodies) {
        for (let d = 2; d <= maxRange; d += 2) {
          const ptX = tipGlobalX + Math.cos(rayGlobalAngle) * d;
          const ptY = tipGlobalY + Math.sin(rayGlobalAngle) * d;
          if (Matter.Query.point(validBodies, { x: ptX, y: ptY }).length > 0) {
            hitDist = d;
            physicalHit = true;
            break;
          }
        }
      }

      if (!physicalHit && mapPixelData) {
        for (let d = 2; d <= maxRange; d += 2) {
          const ptX = tipGlobalX + Math.cos(rayGlobalAngle) * d;
          const ptY = tipGlobalY + Math.sin(rayGlobalAngle) * d;

          const ix = Math.floor(ptX);
          const iy = Math.floor(ptY);

          if (ix >= 0 && iy >= 0 && ix < mapPixelData.width && iy < mapPixelData.height) {
            const idx = (iy * mapPixelData.width + ix) * 4;
            const r = mapPixelData.data[idx];
            const g = mapPixelData.data[idx + 1];
            const b = mapPixelData.data[idx + 2];
            const a = mapPixelData.data[idx + 3];

            if (a > 128) {
              const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
              if (luminance < 128) {
                hitDist = d;
                break;
              }
            }
          }
        }
      }

      beamPoints.push({
        x: p.offsetX + Math.cos(rayRelAngle) * hitDist,
        y: p.offsetY + Math.sin(rayRelAngle) * hitDist
      });
    }

    ctx.beginPath();
    ctx.moveTo(p.offsetX, p.offsetY);
    beamPoints.forEach(pt => ctx.lineTo(pt.x, pt.y));
    ctx.closePath();

    const grad = ctx.createRadialGradient(p.offsetX, p.offsetY, 2, p.offsetX, p.offsetY, maxRange);
    grad.addColorStop(0, `rgba(192, 132, 252, ${0.45 * intensity})`);
    grad.addColorStop(0.5, `rgba(167, 139, 250, ${0.2 * intensity})`);
    grad.addColorStop(1, `rgba(139, 92, 246, 0)`);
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
  ctx.lineTo(-1, 2.8);
  ctx.lineTo(-1, -2.8);
  ctx.closePath();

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
  ctx.moveTo(-3, -5);
  ctx.lineTo(4, -5);
  ctx.lineTo(6, -3);
  ctx.lineTo(6, 3);
  ctx.lineTo(4, 5);
  ctx.lineTo(-3, 5);
  ctx.closePath();
  ctx.fill();

  if (state && state.constraints) {
    ctx.beginPath();
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2;
    ctx.moveTo(0, 0);
    ctx.lineTo(20, 0);
    ctx.stroke();
  }

  ctx.restore();
};

const renderUltrasonicSensor = (ctx, p, state, hexColor) => {
  const maxRange = getUltrasonicMaxRange(p.range);
  const hitDist = state ? Math.min(maxRange, state.lastDist) : maxRange; 
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);
  
  ctx.beginPath();
  ctx.arc(p.offsetX, p.offsetY, 2, 0, 2 * Math.PI);
  ctx.fill();

  ctx.beginPath();
  ctx.strokeStyle = hexColor;
  ctx.globalAlpha = 0.3; 
  ctx.moveTo(p.offsetX, p.offsetY);
  ctx.lineTo(p.offsetX + Math.cos(pAngleRad) * hitDist, p.offsetY + Math.sin(pAngleRad) * hitDist);
  ctx.stroke();
  ctx.globalAlpha = 1.0;
};

const renderRGBSensor = (ctx, p, state, hexColor) => {
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);
  
  ctx.save();
  ctx.translate(p.offsetX, p.offsetY);
  ctx.rotate(pAngleRad);
  
  ctx.fillStyle = hexColor || '#1e293b';
  ctx.fillRect(-4, -5, 8, 10);
  
  ctx.fillStyle = '#ef4444'; ctx.beginPath(); ctx.arc(-1.5, -2.5, 1.2, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(1.5, -2.5, 1.2, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#3b82f6'; ctx.beginPath(); ctx.arc(0, 1.5, 1.2, 0, Math.PI*2); ctx.fill();
  
  ctx.restore();
};

const renderGenericPeripheral = (ctx, p) => {
  const pAngleRad = (p.angle || 0) * (Math.PI / 180);

  ctx.beginPath();
  ctx.arc(p.offsetX, p.offsetY, 2, 0, 2 * Math.PI);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(p.offsetX, p.offsetY);
  ctx.lineTo(p.offsetX + Math.cos(pAngleRad) * 5, p.offsetY + Math.sin(pAngleRad) * 5);
  ctx.stroke();
};

const renderRobotAssembly = (ctx, robot, buildConfig, states, mapPixelData, engine, validBodies) => {
  ctx.save();
  ctx.translate(robot.position.x, robot.position.y);
  ctx.rotate(robot.angle);

  const vOffX = robot.plugin?.visualOffsetX || 0;
  const vOffY = robot.plugin?.visualOffsetY || 0;
  ctx.translate(-vOffX, -vOffY);

  const w2 = Math.max(10, buildConfig.baseLinkW) / 2;
  const h2 = Math.max(10, buildConfig.baseLinkH) / 2;

  const chassisColor = buildConfig.baseLinkColor || DEFAULT_COLORS.base_link;
  const oppChassisColor = getOppositeColor(chassisColor);

  ctx.strokeStyle = oppChassisColor;
  ctx.globalAlpha = 0.15;
  ctx.lineWidth = 1;

  ctx.beginPath();
  for (let x = -w2; x <= w2; x += 10) {
    ctx.moveTo(x, -h2);
    ctx.lineTo(x, h2);
  }
  for (let y = -h2; y <= h2; y += 10) {
    ctx.moveTo(-w2, y);
    ctx.lineTo(w2, y);
  }
  ctx.stroke();

  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 2;

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(15, 0); 
  ctx.lineTo(10, -5);
  ctx.moveTo(15, 0);
  ctx.lineTo(10, 5); 
  ctx.stroke();

  ctx.globalAlpha = 1.0; 

  buildConfig.peripherals.forEach(p => {
    const hexColor = p.color || DEFAULT_COLORS[p.type] || '#ffffff';
    const oppColor = getOppositeColor(hexColor);

    ctx.fillStyle = oppColor;
    ctx.strokeStyle = oppColor;
    ctx.lineWidth = 1.5;

    if (p.type === 'grabber') {
      renderEndEffector(ctx, p, states.endEffector[p.id]);
    } else if (p.type === 'ir_led_sensor') {
      renderOpticalBeam(ctx, p, states.optical[p.id], robot, oppColor, hexColor, mapPixelData, engine, validBodies, vOffX, vOffY);
    } else if (p.type === 'ultrasonic_sensor') {
      renderUltrasonicSensor(ctx, p, states.ultrasonic[p.id], hexColor);
    } else if (p.type === 'rgb_sensor') {
      renderRGBSensor(ctx, p, null, hexColor);
    } else {
      renderGenericPeripheral(ctx, p);
    }
  });

  ctx.restore();
};

// ==========================================
// 4. SIMULATION LOGIC HELPERS
// ==========================================
const processActuator = (cpu, part, pinUis, robot) => {
  const pwmVal = getPinPWM(cpu, part.pin);
  let power = pwmVal / 255.0;

  if (part.directionPin !== undefined && getPinState(cpu, part.directionPin)) {
    power = -power;
  }

  const isRunning = Math.abs(power) > 0;
  const uiEl = pinUis[part.id];

  if (uiEl) {
    if (power > 0) uiEl.className = "transition-colors duration-75 text-emerald-600 dark:text-emerald-400";
    else if (power < 0) uiEl.className = "transition-colors duration-75 text-rose-500 dark:text-rose-400";
    else uiEl.className = "transition-colors duration-75 text-stone-400 dark:text-stone-500";

    uiEl.style.opacity = isRunning ? (0.4 + (Math.abs(power) * 0.6)) : 1;
  }

  if (isRunning) {
    const pAngleRad = (part.angle || 0) * (Math.PI / 180);

    const forceX = Math.cos(pAngleRad) * 1 * power; 
    const forceY = Math.sin(pAngleRad) * 1 * power;
    
    const vOffX = robot.plugin?.visualOffsetX || 0;
    const vOffY = robot.plugin?.visualOffsetY || 0;
    const localX = part.offsetX - vOffX;
    const localY = part.offsetY - vOffY;
    
    const torque = (localX * forceY) - (localY * forceX);

    return [forceX, forceY, torque * 0.0032];
  }

  return [0, 0, 0];
};

const processOpticalSensor = (cpu, part, opticalStates, pinUis) => {
  const intensity = getOpticalLedIntensity(cpu, part);

  opticalStates[part.id] = {
    intensity,
    isHigh: intensity > 0
  };

  const uiEl = pinUis[part.id];

  if (uiEl) {
    if (intensity > 0) {
      uiEl.className = "transition-colors duration-75 text-purple-500 dark:text-purple-400";
      uiEl.style.opacity = (0.35 + (intensity * 0.65)).toString();
    } else {
      uiEl.className = "transition-colors duration-75 text-stone-400 dark:text-stone-500";
      uiEl.style.opacity = "1";
    }
  }
};

const processUltrasonicSensor = (cpu, part, ultrasonicStates, pinUis) => {
  const state = ultrasonicStates[part.id];
  const isEchoing = state && cpu.cycles >= state.echoStart && cpu.cycles < state.echoEnd;
  const uiEl = pinUis[part.id];

  if (uiEl) {
    uiEl.className = isEchoing
      ? "transition-colors duration-75 text-rose-500 dark:text-rose-400"
      : "transition-colors duration-75 text-stone-400 dark:text-stone-500";
  }
};

const processEndEffector = (cpu, part, robot, engine, endEffectorStates, pinUis) => {
  const isHigh = getPinState(cpu, part.pin);

  const state = endEffectorStates[part.id] || (endEffectorStates[part.id] = {
    isHigh: false,
    constraints: null,
    target: null,
    originalGroup: 0,
    originalFilter: null
  });

  const robCos = Math.cos(robot.angle);
  const robSin = Math.sin(robot.angle);
  
  const vOffX = robot.plugin?.visualOffsetX || 0;
  const vOffY = robot.plugin?.visualOffsetY || 0;

  if (isHigh && !state.isHigh) {
    const reach = 20; 
    const partAngleRad = (part.angle || 0) * (Math.PI / 180);

    const tipLocalX = part.offsetX + Math.cos(partAngleRad) * reach;
    const tipLocalY = part.offsetY + Math.sin(partAngleRad) * reach;

    const tipLocalXMatter = tipLocalX - vOffX;
    const tipLocalYMatter = tipLocalY - vOffY;

    const tipGlobalX = robot.position.x + (tipLocalXMatter * robCos) - (tipLocalYMatter * robSin);
    const tipGlobalY = robot.position.y + (tipLocalXMatter * robSin) + (tipLocalYMatter * robCos);

    const heldTargets = new Set(
      Object.values(endEffectorStates)
        .map(s => s?.target)
        .filter(Boolean)
    );

    const validBodies = Matter.Composite.allBodies(engine.world)
      .filter(b => b.plugin && b.plugin.isGraspable && !b.isStatic && !heldTargets.has(b));

    const grabProbe = Matter.Bodies.rectangle(tipGlobalX, tipGlobalY, 20, 20, {
      angle: robot.angle + partAngleRad
    });

    const collisions = Matter.Query.collides(grabProbe, validBodies);

    if (collisions.length > 0) {
      const hitBodies = collisions.map(c => (c.parentA === grabProbe ? c.parentB : c.parentA));
      let target = hitBodies[0];
      let bestDistSq = Infinity;
      for (const candidate of hitBodies) {
        const dx = candidate.position.x - tipGlobalX;
        const dy = candidate.position.y - tipGlobalY;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          target = candidate;
        }
      }

      state.target = target;
      state.originalGroup = target.collisionFilter.group;
      state.originalFilter = { ...target.collisionFilter };

      // Prevent collisions with the robot without disabling collisions between two held objects
      target.collisionFilter.mask &= ~ROBOT_CATEGORY;

      const c1 = Matter.Constraint.create({
        bodyA: robot,
        bodyB: target,
        pointA: { x: tipGlobalX - robot.position.x, y: tipGlobalY - robot.position.y },
        pointB: { x: 0, y: 0 },
        stiffness: 0.9,
        damping: 0.05,
        length: 0,
        render: { visible: false }
      });

      const baseLocalX = part.offsetX;
      const baseLocalY = part.offsetY;

      const baseGlobalX = robot.position.x + ((baseLocalX - vOffX) * robCos) - ((baseLocalY - vOffY) * robSin);
      const baseGlobalY = robot.position.y + ((baseLocalX - vOffX) * robSin) + ((baseLocalY - vOffY) * robCos);

      const dx = baseGlobalX - tipGlobalX;
      const dy = baseGlobalY - tipGlobalY;

      const c2 = Matter.Constraint.create({
        bodyA: robot,
        bodyB: target,
        pointA: { x: baseGlobalX - robot.position.x, y: baseGlobalY - robot.position.y },
        pointB: { x: dx, y: dy },
        stiffness: 0.9,
        damping: 0.05,
        length: 0,
        render: { visible: false }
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
    if (state.constraints) uiEl.className = "transition-colors duration-75 text-violet-600 dark:text-violet-400";
    else if (isHigh) uiEl.className = "transition-colors duration-75 text-yellow-600 dark:text-yellow-400";
    else uiEl.className = "transition-colors duration-75 text-stone-400 dark:text-stone-500";
  }
};

// ==========================================
// 5. MINIMAL UI COMPONENTS
// ==========================================
const Resizer = ({ direction, onMouseDown }) => {
  const isVertical = direction === 'vertical';

  return (
    <div 
      onMouseDown={onMouseDown} 
      className={`flex items-center justify-center shrink-0 group relative z-10 ${
        isVertical ? 'w-1.5 cursor-col-resize' : 'h-1.5 cursor-row-resize'
      }`}
    >
      <div className={`bg-stone-200 dark:bg-stone-700 group-hover:bg-blue-400 dark:group-hover:bg-blue-500 transition-colors ${
        isVertical ? 'w-px h-full' : 'h-px w-full'
      }`} />
    </div>
  );
};

const Input = React.forwardRef(({ type, value, defaultValue, onChange, className, onFocus, onBlur, ...props }, ref) => {
  const isControlled = value !== undefined;
  const [localValue, setLocalValue] = useState(String((isControlled ? value : defaultValue) ?? ''));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (isControlled && !isFocused) {
      setLocalValue(String(value ?? ''));
    }
  }, [isControlled, value, isFocused]);

  const handleChange = (e) => {
    const raw = e.target.value;
    setLocalValue(raw);
    if (type === 'number') {
      if (raw === '' || raw === '-' || raw.endsWith('.') || raw.endsWith('.0')) {
        return;
      }
      const num = Number(raw);
      const currentVal = (value === '' || value === null || value === undefined) ? 0 : Number(value);
      if (!isNaN(num) && onChange && num !== currentVal) onChange(num);
    } else {
      if (onChange && raw !== String(value ?? '')) onChange(raw);
    }
  };

  const handleBlur = (e) => {
    setIsFocused(false);
    if (type === 'number') {
      const trimmed = e.target.value.trim();
      if (!isControlled && trimmed === '') {
        setLocalValue('');
      } else {
        const num = parseFloat(trimmed);
        const finalVal = (isNaN(num) || !isFinite(num)) ? 0 : num;
        setLocalValue(String(finalVal));
        const currentVal = (value === '' || value === null || value === undefined) ? 0 : Number(value);
        if (onChange && finalVal !== currentVal) onChange(finalVal);
      }
    }
    onBlur?.(e);
  };

  const handleFocus = (e) => {
    setIsFocused(true);
    onFocus?.(e);
  };

  return (
    <input
      ref={ref}
      type="text"
      inputMode={type === 'number' ? 'decimal' : 'text'}
      value={localValue}
      onChange={handleChange}
      onBlur={handleBlur}
      onFocus={handleFocus}
      className={`bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] ${className || ''}`}
      {...props}
    />
  );
});

const SourceEditor = ({ tabs, activeTabId, setActiveTabId, editorTheme, addTab, closeTab, handleEditorChange }) => {
  const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];
  return (
    <div className="flex flex-col h-full">
      <div className="flex bg-stone-100 dark:bg-stone-900 border-b border-stone-200 dark:border-stone-800 text-[11px] shrink-0">
        {tabs.map(tab => (
          <div key={tab.id} className={`flex items-center px-2 py-1 cursor-pointer border-r border-stone-200 dark:border-stone-800 ${tab.id === activeTabId ? 'bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100' : 'text-stone-500'}`} onClick={() => setActiveTabId(tab.id)}>
            {tab.name}
            {tabs.length > 1 && <button onClick={(e) => { e.stopPropagation(); closeTab(tab.id); }} className="ml-1.5 text-rose-500 hover:text-rose-700"><X size={10} /></button>}
          </div>
        ))}
        <button onClick={addTab} className="px-2 py-1 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"><Plus size={12} /></button>
      </div>
      <div className="flex-1 min-h-0">
        <Editor
          height="100%"
          defaultLanguage="cpp"
          path={activeTab?.id}
          theme={editorTheme}
          value={activeTab?.content || ''}
          onChange={handleEditorChange}
          options={{ minimap: { enabled: false }, fontSize: 12, lineNumbers: 'on' }}
        />
      </div>
    </div>
  );
};

const TelemetryConsole = ({ runtimeLogs, runtimeLogEndRef, uartConsoleRef }) => (
  <div className="flex h-full text-[11px] font-mono">
    <div className="w-1/2 flex flex-col border-r border-stone-200 dark:border-stone-800">
      <div className="px-2 py-1 border-b border-stone-200 dark:border-stone-800 font-sans font-bold text-stone-600 dark:text-stone-400">Output</div>
      <div className="flex-1 p-1.5 overflow-y-auto custom-scrollbar">
        {runtimeLogs.map((log, i) => <div key={i}>{log}</div>)}
        <div ref={runtimeLogEndRef} />
      </div>
    </div>
    <div className="w-1/2 flex flex-col">
      <div className="px-2 py-1 border-b border-stone-200 dark:border-stone-800 font-sans font-bold text-stone-600 dark:text-stone-400">Serial 115200</div>
      <div ref={uartConsoleRef} className="flex-1 p-1.5 overflow-y-auto whitespace-pre-wrap custom-scrollbar" />
    </div>
  </div>
);

const PhysicsViewport = ({ environmentMap, handleMapImport, clearEnvironmentMap, sceneRef }) => (
  <div className="flex flex-col h-full">
    <div className="flex items-center justify-between px-2 py-1 border-b border-stone-200 dark:border-stone-800 text-[11px] shrink-0">
      <span className="font-bold text-stone-600 dark:text-stone-400">Viewport</span>
      <div className="flex gap-2">
        {environmentMap && <button onClick={clearEnvironmentMap} className="flex items-center gap-1 hover:text-rose-500"><Trash2 size={10}/> Clear</button>}
        <label className="flex items-center gap-1 cursor-pointer hover:text-stone-900 dark:hover:text-stone-100">
          <ImagePlus size={10}/> Import
          <input type="file" accept="image/*" className="hidden" onChange={handleMapImport} />
        </label>
      </div>
    </div>
    <div className="flex-1 relative" style={{ backgroundImage: environmentMap ? `url(${environmentMap})` : 'radial-gradient(circle, #d6d3d1 1px, transparent 1px)', backgroundSize: environmentMap ? 'auto' : '24px 24px', backgroundPosition: 'center', backgroundRepeat: environmentMap ? 'no-repeat' : 'repeat' }}>
      <div ref={sceneRef} className="absolute inset-0" />
    </div>
  </div>
);

const renderAnalogPinSelect = (pinValue, onChange) => (
  <select value={pinValue} onChange={onChange} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">
    {pinValue < 14 && (
      <option value={pinValue}>
        {pinValue === 0 ? 'D0 (RX)' : pinValue === 1 ? 'D1 (TX)' : `D${pinValue}`}
      </option>
    )}
    {ANALOG_PIN_OPTIONS}
  </select>
);

const HardwareConfig = ({ hardwareConfig, updateBaseLink, updatePeripheral, removePeripheral, addPeripheral, selectedPeripheral, setSelectedPeripheral, uiRefs }) => (
  <div className="space-y-2 text-[11px]">
    <div className="flex items-center justify-between">
      <span className="font-bold text-stone-600 dark:text-stone-400">Chassis</span>
      <div className="flex gap-1.5 items-center">
        <input type="color" value={hardwareConfig.baseLinkColor} onChange={e => updateBaseLink('baseLinkColor', e.target.value)} className="w-5 h-5 rounded cursor-pointer" />
        <Input type="number" value={hardwareConfig.baseLinkW} onChange={v => updateBaseLink('baseLinkW', v)} className="w-10" />
        <Input type="number" value={hardwareConfig.baseLinkH} onChange={v => updateBaseLink('baseLinkH', v)} className="w-10" />
      </div>
    </div>
    <div className="flex items-center justify-between">
      <span className="font-bold text-stone-600 dark:text-stone-400">Components</span>
      <div className="flex gap-1.5 items-center">
        <select value={selectedPeripheral} onChange={e => setSelectedPeripheral(e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PART_OPTIONS}</select>
        <button onClick={() => addPeripheral(selectedPeripheral)} className="text-blue-500 hover:text-blue-600">+ Add</button>
      </div>
    </div>
    {hardwareConfig.peripherals.map(p => (
      <div key={p.id} className="p-1.5 border border-stone-200 dark:border-stone-800 rounded space-y-1.5 relative">
        <button onClick={() => removePeripheral(p.id)} className="absolute top-1 right-1 text-stone-400 hover:text-rose-500"><X size={10}/></button>
        <div className="flex items-center gap-1.5 pr-3">
          <span ref={el => uiRefs.current.pins[p.id] = el}>●</span>
          <span className="font-bold">{TYPE_TAGS[p.type]}</span>
          <Input value={p.name} onChange={v => updatePeripheral(p.id, 'name', v)} className="flex-1 text-left" />
          <input type="color" value={p.color} onChange={e => updatePeripheral(p.id, 'color', e.target.value)} className="w-4 h-4 rounded cursor-pointer" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {p.type === 'dc_motor' && <>
            <label>PWM <select value={p.pin} onChange={e => updatePeripheral(p.id, 'pin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PIN_OPTIONS}</select></label>
            <label>DIR <select value={p.directionPin} onChange={e => updatePeripheral(p.id, 'directionPin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PIN_OPTIONS}</select></label>
          </>}
          {p.type === 'ir_led_sensor' && <>
            <label>LED <select value={p.ledPin ?? (p.pin < 14 ? p.pin : -1)} onChange={e => updatePeripheral(p.id, 'ledPin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none"><option value={-1}>Always On</option>{PIN_OPTIONS}</select></label>
            <label>Pin <select value={p.pin} onChange={e => updatePeripheral(p.id, 'pin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PIN_OPTIONS}</select></label>
          </>}
          {p.type === 'grabber' && (
            <label>Pin <select value={p.pin} onChange={e => updatePeripheral(p.id, 'pin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PIN_OPTIONS}</select></label>
          )}
          {p.type === 'ultrasonic_sensor' && <>
            <label>Trig <select value={p.triggerPin} onChange={e => updatePeripheral(p.id, 'triggerPin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PIN_OPTIONS}</select></label>
            <label>Echo <select value={p.echoPin} onChange={e => updatePeripheral(p.id, 'echoPin', e.target.value)} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none">{PIN_OPTIONS}</select></label>
            <label>Range <Input type="number" value={p.range ?? 400} onChange={v => updatePeripheral(p.id, 'range', v)} className="w-10" /></label>
          </>}
          {p.type === 'rgb_sensor' && <>
            <label>R {renderAnalogPinSelect(p.pinR, e => updatePeripheral(p.id, 'pinR', e.target.value))}</label>
            <label>G {renderAnalogPinSelect(p.pinG, e => updatePeripheral(p.id, 'pinG', e.target.value))}</label>
            <label>B {renderAnalogPinSelect(p.pinB, e => updatePeripheral(p.id, 'pinB', e.target.value))}</label>
          </>}
          <label>X <Input type="number" value={p.offsetX} onChange={v => updatePeripheral(p.id, 'offsetX', v)} className="w-10" /></label>
          <label>Y <Input type="number" value={p.offsetY} onChange={v => updatePeripheral(p.id, 'offsetY', v)} className="w-10" /></label>
          <label>° <Input type="number" value={p.angle} onChange={v => updatePeripheral(p.id, 'angle', v)} className="w-10" /></label>
        </div>
      </div>
    ))}
  </div>
);

const EnvironmentConfig = ({ sceneEntities, addSceneEntity, removeSceneEntity, updateSceneEntity, getEntityPose, uiRefs, sceneResetKey }) => {
  const commitScenePoseField = (inputEl, entity, key) => {
    const raw = inputEl.value.trim();
    const initialVal = inputEl.dataset.focusVal;
    delete inputEl.dataset.focusVal;

    if (initialVal !== undefined && raw === initialVal.trim()) {
      return;
    }

    if (raw !== '') {
      const num = Number(raw);
      if (Number.isFinite(num)) {
        updateSceneEntity(entity.id, key, num);
        if (key === 'angle') {
          const normalizedDeg = (((num % 360) + 360) % 360);
          inputEl.value = normalizedDeg.toFixed(2);
        } else {
          inputEl.value = String(Math.round(num));
        }
        return;
      }
    }

    const livePose = getEntityPose ? getEntityPose(entity.id) : null;
    if (livePose) {
      if (key === 'x') inputEl.value = String(Math.round(livePose.x));
      else if (key === 'y') inputEl.value = String(Math.round(livePose.y));
      else inputEl.value = livePose.angleDeg.toFixed(2);
    } else {
      if (key === 'x') inputEl.value = String(Math.round(entity.x));
      else if (key === 'y') inputEl.value = String(Math.round(entity.y));
      else inputEl.value = ((((Number(entity.angle) || 0) % 360) + 360) % 360).toFixed(2);
    }
  };

  return (
    <div className="space-y-2 text-[11px]">
      <div className="flex justify-between items-center">
        <span className="font-bold text-stone-600 dark:text-stone-400">Environment</span>
        <button onClick={addSceneEntity} className="text-purple-500 hover:text-purple-600 flex items-center gap-1"><Box size={10}/> Add</button>
      </div>
      {sceneEntities.map(e => {
        const livePose = getEntityPose ? getEntityPose(e.id) : null;
        const displayX = Math.round(livePose ? livePose.x : e.x);
        const displayY = Math.round(livePose ? livePose.y : e.y);
        const displayAngle = (livePose ? livePose.angleDeg : ((((Number(e.angle) || 0) % 360) + 360) % 360)).toFixed(2);

        return (
          <div key={`${e.id}-${sceneResetKey}`} className="p-1.5 border border-stone-200 dark:border-stone-800 rounded space-y-1.5 relative">
            <button onClick={() => removeSceneEntity(e.id)} className="absolute top-1 right-1 text-stone-400 hover:text-rose-500"><X size={10}/></button>
            <div className="flex items-center gap-1.5 pr-3">
              <span className={`text-[9px] font-bold px-1 rounded ${e.isStatic ? 'bg-stone-200 dark:bg-stone-800' : 'bg-purple-200 dark:bg-purple-900'}`}>{e.isStatic ? 'STATIC' : 'DYNAMIC'}</span>
              <Input value={e.name} onChange={v => updateSceneEntity(e.id, 'name', v)} className="flex-1 text-left" />
              <input type="color" value={e.color} onChange={ev => updateSceneEntity(e.id, 'color', ev.target.value)} className="w-4 h-4 rounded cursor-pointer" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <label>W <Input type="number" value={e.w} onChange={v => updateSceneEntity(e.id, 'w', v)} className="w-9" /></label>
              <label>H <Input type="number" value={e.h} onChange={v => updateSceneEntity(e.id, 'h', v)} className="w-9" /></label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={e.isStatic} onChange={ev => updateSceneEntity(e.id, 'isStatic', ev.target.checked)} /> Static</label>
              <label className="flex items-center gap-1"><input type="checkbox" disabled={e.isStatic} checked={!e.isStatic && e.isGraspable} onChange={ev => updateSceneEntity(e.id, 'isGraspable', ev.target.checked)} /> Grasp</label>
            </div>
            <div className="flex gap-1.5">
              <label>X <input ref={el => uiRefs.current.arena[`x-${e.id}`] = el} type="text" inputMode="decimal" defaultValue={displayX} onFocus={ev => { ev.target.dataset.focusVal = ev.target.value; }} onBlur={ev => commitScenePoseField(ev.target, e, 'x')} onKeyDown={ev => { if (ev.key === 'Enter') { delete ev.currentTarget.dataset.focusVal; ev.currentTarget.blur(); } }} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] w-10" /></label>
              <label>Y <input ref={el => uiRefs.current.arena[`y-${e.id}`] = el} type="text" inputMode="decimal" defaultValue={displayY} onFocus={ev => { ev.target.dataset.focusVal = ev.target.value; }} onBlur={ev => commitScenePoseField(ev.target, e, 'y')} onKeyDown={ev => { if (ev.key === 'Enter') { delete ev.currentTarget.dataset.focusVal; ev.currentTarget.blur(); } }} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] w-10" /></label>
              <label>° <input ref={el => uiRefs.current.arena[`ang-${e.id}`] = el} type="text" inputMode="decimal" defaultValue={displayAngle} onFocus={ev => { ev.target.dataset.focusVal = ev.target.value; }} onBlur={ev => commitScenePoseField(ev.target, e, 'angle')} onKeyDown={ev => { if (ev.key === 'Enter') { delete ev.currentTarget.dataset.focusVal; ev.currentTarget.blur(); } }} className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] w-10" /></label>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const OdometryPanel = ({ injectPoseOverride, poseInputs, setPoseInputs, uiRefs }) => (
  <div className="space-y-2 text-[11px]">
    <div className="grid grid-cols-2 gap-1.5 font-mono">
      <div>PORTB: <span ref={el => uiRefs.current.hud.portb = el}>00000000</span></div>
      <div>X: <span ref={el => uiRefs.current.hud.x = el}>0</span></div>
      <div>Y: <span ref={el => uiRefs.current.hud.y = el}>0</span></div>
      <div>YAW: <span ref={el => uiRefs.current.hud.yaw = el}>0.00</span>°</div>
    </div>
    <div className="pt-1.5 border-t border-stone-200 dark:border-stone-800">
      <div className="font-bold mb-1.5 text-stone-600 dark:text-stone-400">Position Override</div>
      <div className="grid grid-cols-3 gap-1.5 mb-1.5">
        <label>
          X
          <input
            type="text"
            inputMode="decimal"
            value={poseInputs.x}
            onChange={e => setPoseInputs(prev => ({ ...prev, x: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') injectPoseOverride(); }}
            className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] w-full"
          />
        </label>
        <label>
          Y
          <input
            type="text"
            inputMode="decimal"
            value={poseInputs.y}
            onChange={e => setPoseInputs(prev => ({ ...prev, y: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') injectPoseOverride(); }}
            className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] w-full"
          />
        </label>
        <label>
          °
          <input
            type="text"
            inputMode="decimal"
            value={poseInputs.yaw}
            onChange={e => setPoseInputs(prev => ({ ...prev, yaw: e.target.value }))}
            onKeyDown={e => { if (e.key === 'Enter') injectPoseOverride(); }}
            className="bg-transparent border-b border-stone-300 dark:border-stone-600 outline-none text-center text-[11px] w-full"
          />
        </label>
      </div>
      <button onClick={injectPoseOverride} className="w-full py-0.5 bg-stone-200 dark:bg-stone-800 rounded hover:bg-stone-300 dark:hover:bg-stone-700">Set Position</button>
    </div>
  </div>
);

const WorkspaceInspector = ({ activeTab, setActiveTab, ...props }) => (
  <div className="flex flex-col h-full">
    <div className="flex border-b border-stone-200 dark:border-stone-800 text-[11px] shrink-0">
      {['hardware', 'environment', 'odometry'].map(t => (
        <button key={t} onClick={() => setActiveTab(t)} className={`px-2 py-1 capitalize ${activeTab === t ? 'bg-stone-200 dark:bg-stone-800 font-bold' : 'text-stone-500'}`}>{t}</button>
      ))}
    </div>
    <div className="flex-1 overflow-y-auto p-2 custom-scrollbar">
      {activeTab === 'hardware' && <HardwareConfig {...props} />}
      {activeTab === 'environment' && <EnvironmentConfig {...props} />}
      {activeTab === 'odometry' && <OdometryPanel {...props} />}
    </div>
  </div>
);

// ==========================================
// 6. MAIN APP COMPONENT
// ==========================================
const CROSS_COMPILER_ENDPOINT = window.__COMPILER_ENDPOINT__ || 'http://localhost:8080/build';

function App() {
  const initialWorkspaceConfig = getWorkspaceConfig();

  const [tabs, setTabs] = useState(() => {
    try {
      const saved = safeStorageGet('editor-tabs');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [{ id: generateId(), name: 'main.ino', content: defaultSourceCode }];
  });

  const [activeTabId, setActiveTabId] = useState(() => {
    return safeStorageGet('editor-active-tab') || null;
  });

  const validActiveTabId = tabs.length > 0 ? (tabs.find(t => t.id === activeTabId) ? activeTabId : tabs[0].id) : null;

  const [runtimeLogs, setRuntimeLogs] = useState(['> Simulation environment loaded.']);
  const [editorTheme, setEditorTheme] = useState('vs-dark');
  const [sceneResetKey, setSceneResetKey] = useState(0);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    setEditorTheme(mediaQuery.matches ? 'vs-dark' : 'vs');
    const handleChange = (e) => setEditorTheme(e.matches ? 'vs-dark' : 'vs');
    if (mediaQuery.addEventListener) mediaQuery.addEventListener('change', handleChange);
    else mediaQuery.addListener(handleChange);
    return () => {
      if (mediaQuery.removeEventListener) mediaQuery.removeEventListener('change', handleChange);
      else mediaQuery.removeListener(handleChange);
    };
  }, []);

  const [hardwareConfig, setHardwareConfig] = useState(initialWorkspaceConfig.hardwareConfig || DEFAULT_WORKSPACE_CONFIG.hardwareConfig);
  const [sceneEntities, setSceneEntities] = useState(initialWorkspaceConfig.sceneEntities || DEFAULT_WORKSPACE_CONFIG.sceneEntities);
  const [activeTab, setActiveTab] = useState('hardware');
  const [selectedPeripheral, setSelectedPeripheral] = useState('dc_motor');
  const [isRunning, setIsRunning] = useState(false);

  const [poseInputs, setPoseInputs] = useState(() =>
    formatPoseInputs(
      initialWorkspaceConfig.originX,
      initialWorkspaceConfig.originY,
      initialWorkspaceConfig.originYaw
    )
  );

  const [leftWidth, setLeftWidth] = useState(50);
  const [editorHeight, setEditorHeight] = useState(65);
  const [canvasHeight, setCanvasHeight] = useState(65);
  const [isDragging, setIsDragging] = useState(false);
  const [dragDirection, setDragDirection] = useState(null);

  const isRunningRef = useRef(false);
  const hardwareConfigRef = useRef(hardwareConfig);
  const sceneEntitiesRef = useRef(sceneEntities);
  const environmentMapRef = useRef(null);
  const requestRef = useRef(null);
  const runtimeLogEndRef = useRef(null);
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
  const dragCleanupRef = useRef(null);

  const mainContainerRef = useRef(null);
  const leftPanelRef = useRef(null);
  const rightPanelRef = useRef(null);

  const uiRefs = useRef({
    hud: { portb: null, x: null, y: null, yaw: null },
    pins: {},
    arena: {}
  });

  const [environmentMap, setEnvironmentMap] = useState(() => {
    return safeStorageGet('environment-map-cache') || null;
  });

  const setSimState = useCallback((state) => {
    isRunningRef.current = state;
    setIsRunning(state);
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

    if (image) {
      image.onload = null;
      image.onerror = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.(true);
    };
  }, []);

  const handleDrag = (e, setter, direction, containerRef) => {
    e.preventDefault();
    dragCleanupRef.current?.();

    const container = containerRef.current;
    if (!container) return;

    setIsDragging(true);
    setDragDirection(direction);
    const rect = container.getBoundingClientRect();

    const onMouseMove = (ev) => {
      let percent;
      if (direction === 'vertical') {
        percent = ((ev.clientX - rect.left) / rect.width) * 100;
      } else {
        percent = ((ev.clientY - rect.top) / rect.height) * 100;
      }
      setter(Math.max(15, Math.min(85, percent)));
    };

    const cleanup = (isUnmount = false) => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (!isUnmount) {
        setIsDragging(false);
        setDragDirection(null);
      }
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    const onMouseUp = () => {
      cleanup(false);
    };

    dragCleanupRef.current = cleanup;
    document.body.style.cursor = direction === 'vertical' ? 'col-resize' : 'row-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  const stopSimulation = useCallback((shouldLog = true) => {
    cancelPendingCompilation();
    setSimState(false);

    if (requestRef.current != null) {
      cancelAnimationFrame(requestRef.current);
      requestRef.current = null;
    }

    robotAngVelRef.current = 0;
    ultrasonicSensorStatesRef.current = {};
    opticalSensorStatesRef.current = {};

    const engine = engineRef.current;

    if (engine) {
      Object.values(endEffectorStatesRef.current).forEach((state) => {
        releaseEndEffectorState(engine, state);
      });
    }

    endEffectorStatesRef.current = {};

    Object.values(uiRefs.current.pins).forEach((element) => {
      if (element) {
        element.className =
          "transition-colors duration-75 text-stone-400 dark:text-stone-500";
        element.style.opacity = "1";
      }
    });

    const stopBody = (body) => {
      if (!body || body.isStatic) return;

      Matter.Body.setVelocity(body, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(body, 0);

      body.force.x = 0;
      body.force.y = 0;
      body.torque = 0;
    };

    if (engine) {
      Matter.Composite.allBodies(engine.world).forEach(stopBody);
    }

    stopBody(robotRef.current);
    sceneBodiesRef.current.forEach(stopBody);

    if (shouldLog) {
      setRuntimeLogs((prev) => [...prev, "> Simulation stopped."]);
    }
  }, [cancelPendingCompilation, setSimState]);

  const haltSimulation = useCallback(() => {
    stopSimulation(true);
  }, [stopSimulation]);

  const clearSceneBodies = useCallback(() => {
    const engine = engineRef.current;
    if (engine) {
      sceneBodiesRef.current.forEach((b) => Matter.World.remove(engine.world, b));
    }
    sceneBodiesRef.current = new Map();
  }, []);

  const updateEnvironmentPixelMap = useCallback(() => {
    cancelPendingEnvironmentImage();

    const version = environmentLoadVersionRef.current;
    const { w, h } = canvasSizeRef.current;
    const canvas = offscreenCanvasRef.current;
    const ctx = offscreenCtxRef.current;

    environmentPixelDataRef.current = null;
    environmentMapLoadedRef.current = false;

    if (
      !canvas ||
      !ctx ||
      !Number.isFinite(w) ||
      !Number.isFinite(h) ||
      w < 1 ||
      h < 1
    ) {
      environmentMapLoadedRef.current = true;
      return;
    }

    canvas.width = w;
    canvas.height = h;

    const width = canvas.width;
    const height = canvas.height;

    try {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      environmentPixelDataRef.current =
        ctx.getImageData(0, 0, width, height);
    } catch (error) {
      console.warn("Failed to initialize environment pixel sampling.", error);
      environmentMapLoadedRef.current = true;
      return;
    }

    const source = environmentMapRef.current;

    if (!source) {
      environmentMapLoadedRef.current = true;
      return;
    }

    const image = new Image();
    pendingEnvironmentImageRef.current = image;

    const isCurrentImage = () =>
      environmentLoadVersionRef.current === version &&
      pendingEnvironmentImageRef.current === image &&
      offscreenCanvasRef.current === canvas;

    const finish = () => {
      image.onload = null;
      image.onerror = null;

      if (pendingEnvironmentImageRef.current === image) {
        pendingEnvironmentImageRef.current = null;
      }

      environmentMapLoadedRef.current = true;
    };

    image.onload = () => {
      if (!isCurrentImage()) return;

      try {
        ctx.drawImage(
          image,
          (width - image.naturalWidth) / 2,
          (height - image.naturalHeight) / 2
        );

        environmentPixelDataRef.current =
          ctx.getImageData(0, 0, width, height);
      } catch (error) {
        console.warn("Failed to sample environment map pixels.", error);
        environmentPixelDataRef.current = null;
      } finally {
        finish();
      }
    };

    image.onerror = () => {
      if (!isCurrentImage()) return;

      console.warn("Failed to load environment map for pixel sampling.");
      environmentPixelDataRef.current = null;
      finish();
    };

    image.crossOrigin = "anonymous";
    image.src = source;
  }, [cancelPendingEnvironmentImage]);

  useEffect(() => {
    environmentMapRef.current = environmentMap;
    updateEnvironmentPixelMap();
  }, [environmentMap, updateEnvironmentPixelMap]);

  useEffect(() => { hardwareConfigRef.current = hardwareConfig; }, [hardwareConfig]);
  useEffect(() => { sceneEntitiesRef.current = sceneEntities; }, [sceneEntities]);

  useEffect(() => {
    const current = getWorkspaceConfig();
    const nextConfig = { ...current, hardwareConfig, sceneEntities };
    safeStorageSet('workspace-config', JSON.stringify(nextConfig));
  }, [hardwareConfig, sceneEntities]);

  useEffect(() => {
    safeStorageSet('editor-tabs', JSON.stringify(tabs));
    if (validActiveTabId) safeStorageSet('editor-active-tab', validActiveTabId);
  }, [tabs, validActiveTabId]);

  useEffect(() => {
    runtimeLogEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [runtimeLogs]);

  const handleEditorChange = (value) => {
    if (!validActiveTabId) return;
    setTabs(prev => prev.map(t => t.id === validActiveTabId ? { ...t, content: value } : t));
  };

  const addTab = () => {
    const newId = generateId();
    setTabs(prev => {
      const existingNames = new Set(prev.map(t => t.name));
      let index = prev.length;
      let candidate = `sketch${index}.ino`;
      while (existingNames.has(candidate)) {
        index += 1;
        candidate = `sketch${index}.ino`;
      }
      const newTab = { id: newId, name: candidate, content: '' };
      return [...prev, newTab];
    });
    setActiveTabId(newId);
  };

  const closeTab = (id) => {
    if (tabs.length <= 1) return;
    const idx = tabs.findIndex(t => t.id === id);
    const newTabs = tabs.filter(t => t.id !== id);
    setTabs(newTabs);
    if (id === validActiveTabId) {
      const nextActive = newTabs[Math.min(idx, newTabs.length - 1)];
      setActiveTabId(nextActive.id);
    }
  };

  const handleMapImport = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const base64Str = event.target.result;
      setEnvironmentMap(base64Str);
      if (safeStorageSet('environment-map-cache', base64Str)) {
        setRuntimeLogs(prev => [...prev, `> Background image loaded and cached: ${file.name}`]);
      } else {
        setRuntimeLogs(prev => [...prev, `> Background image loaded: ${file.name}`, `> Warning: Background image exceeds local storage quota; caching skipped.`]);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = null;
  };

  const clearEnvironmentMap = () => {
    setEnvironmentMap(null);
    safeStorageRemove('environment-map-cache');
    setRuntimeLogs(prev => [...prev, `> Background image cleared from workspace.`]);
  };

  const exportProject = async () => {
    const zip = new JSZip();
    const codeFolder = zip.folder("code");
    const usedFileNames = new Set();
    tabs.forEach((tab, idx) => {
      let fileName = tab.name || `sketch${idx}.ino`;
      if (usedFileNames.has(fileName)) {
        const dotIdx = fileName.lastIndexOf('.');
        const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
        const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
        let suffix = 1;
        while (usedFileNames.has(`${base}_${suffix}${ext}`)) {
          suffix += 1;
        }
        fileName = `${base}_${suffix}${ext}`;
      }
      usedFileNames.add(fileName);
      codeFolder.file(fileName, tab.content);
    });
    if (environmentMap) {
      const base64Data = environmentMap.split(',')[1];
      const mimeType = environmentMap.split(';')[0].split(':')[1];
      const ext = mimeType.split('/')[1] || 'png';
      zip.folder("environment").file(`map.${ext}`, base64Data, { base64: true });
    }
    const currentConfig = getWorkspaceConfig();
    const workspaceConfig = {
      originX: currentConfig.originX,
      originY: currentConfig.originY,
      originYaw: currentConfig.originYaw,
      hardwareConfig: hardwareConfig,
      sceneEntities: sceneEntities
    };
    zip.file("workspace.json", JSON.stringify(workspaceConfig, null, 2));
    try {
      const content = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = "arduino_project.zip";
      a.click();
      URL.revokeObjectURL(url);
      setRuntimeLogs(prev => [...prev, '> Project exported: arduino_project.zip saved.']);
    } catch (err) {
      setRuntimeLogs(prev => [...prev, `> Export failed: ${err.message}`]);
    }
  };

  const importProject = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    stopSimulation(isRunningRef.current);
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = "";
    try {
      const zip = await JSZip.loadAsync(file);
      const workspaceFile = zip.file("workspace.json");
      if (workspaceFile) {
        const text = await workspaceFile.async("string");
        const parsed = JSON.parse(text);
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
        setSceneResetKey(k => k + 1);

        robotAngVelRef.current = 0;
        if (robotRef.current) {
          Matter.Body.setPosition(robotRef.current, { x: originX, y: originY });
          Matter.Body.setAngle(robotRef.current, originYaw);
          Matter.Body.setVelocity(robotRef.current, { x: 0, y: 0 });
          Matter.Body.setAngularVelocity(robotRef.current, 0);
        }
        setPoseInputs(formatPoseInputs(originX, originY, originYaw));
        safeStorageSet('workspace-config', JSON.stringify({
          ...DEFAULT_WORKSPACE_CONFIG,
          ...parsed,
          originX,
          originY,
          originYaw,
          hardwareConfig: normalizedHardware,
          sceneEntities: nextEntities
        }));
      }
      const envFolder = zip.folder("environment");
      let mapFile = null;
      if (envFolder) {
        envFolder.forEach((relativePath, zipEntry) => {
          if (!zipEntry.dir && relativePath.startsWith("map.")) {
            mapFile = zipEntry;
          }
        });
      }
      if (mapFile) {
        const base64 = await mapFile.async("base64");
        const ext = mapFile.name.split('.').pop()?.toLowerCase() || 'png';
        const mimeType =
          ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' :
          ext === 'svg' ? 'image/svg+xml' :
          `image/${ext}`;
        const dataUrl = `data:${mimeType};base64,${base64}`;
        setEnvironmentMap(dataUrl);
        if (!safeStorageSet('environment-map-cache', dataUrl)) {
          setRuntimeLogs(prev => [...prev, `> Warning: Map image exceeds local storage quota.`]);
        }
      } else {
        setEnvironmentMap(null);
        safeStorageRemove('environment-map-cache');
      }
      const codeFolder = zip.folder("code");
      if (codeFolder) {
        const filePromises = [];
        codeFolder.forEach((relativePath, zipEntry) => {
          if (!zipEntry.dir) {
            filePromises.push(
              zipEntry.async("string").then(content => ({
                id: generateId(),
                name: relativePath,
                content: content
              }))
            );
          }
        });
        
        const newTabs = await Promise.all(filePromises);
        
        if (newTabs.length > 0) {
          setTabs(newTabs);
          setActiveTabId(newTabs[0].id);
        }
      }
      setRuntimeLogs(prev => [...prev, '> Project imported successfully. Workspace reconstructed.']);
    } catch (err) {
      setRuntimeLogs(prev => [...prev, `> Error importing project: ${err.message}`]);
    } finally {
      e.target.value = null;
    }
  };

  const exportWorkspaceConfig = () => {
    const configData = safeStorageGet('workspace-config') || JSON.stringify(getWorkspaceConfig());
    const blob = new Blob([configData], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = "workspace_config.json";
    a.click();
    URL.revokeObjectURL(url);
    setRuntimeLogs(prev => [...prev, '> Board configuration exported: workspace_config.json saved.']);
  };

  const importWorkspaceConfig = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    stopSimulation(isRunningRef.current);
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Invalid configuration format.');
        }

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

        const nextSceneEntities = Array.isArray(parsed.sceneEntities)
          ? parsed.sceneEntities
          : sceneEntitiesRef.current;

        const hasOriginX = parsed.originX !== undefined && Number.isFinite(Number(parsed.originX));
        const hasOriginY = parsed.originY !== undefined && Number.isFinite(Number(parsed.originY));
        const hasOriginYaw = parsed.originYaw !== undefined && Number.isFinite(Number(parsed.originYaw));

        const nextOriginX = hasOriginX ? Number(parsed.originX) : current.originX;
        const nextOriginY = hasOriginY ? Number(parsed.originY) : current.originY;
        const nextOriginYaw = hasOriginYaw ? Number(parsed.originYaw) : current.originYaw;

        if (parsed.hardwareConfig) {
          setHardwareConfig(nextHardwareConfig);
        }
        if (Array.isArray(parsed.sceneEntities)) {
          clearSceneBodies();
          setSceneEntities(nextSceneEntities);
          setSceneResetKey(k => k + 1);
        }
        if (hasOriginX || hasOriginY || hasOriginYaw) {
          robotAngVelRef.current = 0;
          if (robotRef.current) {
            Matter.Body.setPosition(robotRef.current, { x: nextOriginX, y: nextOriginY });
            Matter.Body.setAngle(robotRef.current, nextOriginYaw);
            Matter.Body.setVelocity(robotRef.current, { x: 0, y: 0 });
            Matter.Body.setAngularVelocity(robotRef.current, 0);
          }
          setPoseInputs(formatPoseInputs(nextOriginX, nextOriginY, nextOriginYaw));
        }

        safeStorageSet('workspace-config', JSON.stringify({
          ...current,
          ...parsed,
          originX: nextOriginX,
          originY: nextOriginY,
          originYaw: nextOriginYaw,
          hardwareConfig: nextHardwareConfig,
          sceneEntities: nextSceneEntities
        }));
        setRuntimeLogs(prev => [...prev, '> Board configuration imported. Workspace environment reconstructed.']);
      } catch (err) {
        setRuntimeLogs(prev => [...prev, '> Error: Malformed or invalid configuration file.']);
      } finally {
        e.target.value = null;
      }
    };
    reader.onerror = () => {
      setRuntimeLogs(prev => [...prev, '> Error: Failed to read configuration file.']);
      e.target.value = null;
    };
    reader.readAsText(file);
  };

  const restoreFactoryDefaults = () => {
    stopSimulation(isRunningRef.current);
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = "";
    safeStorageRemove('editor-tabs');
    safeStorageRemove('editor-active-tab');
    const baseHardwareConfig = {
      baseLinkW: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.baseLinkW,
      baseLinkH: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.baseLinkH,
      baseLinkColor: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.baseLinkColor,
      peripherals: DEFAULT_WORKSPACE_CONFIG.hardwareConfig.peripherals.map(p => ({ ...p, id: generateId() }))
    };
    clearSceneBodies();
    setSelectedPeripheral('dc_motor');
    setHardwareConfig(baseHardwareConfig);
    setSceneEntities(DEFAULT_WORKSPACE_CONFIG.sceneEntities);
    setSceneResetKey(k => k + 1);
    const newMainTab = { id: generateId(), name: 'main.ino', content: defaultSourceCode };
    setTabs([newMainTab]);
    setActiveTabId(newMainTab.id);
    robotAngVelRef.current = 0;
    if (robotRef.current) {
      Matter.Body.setPosition(robotRef.current, { x: DEFAULT_WORKSPACE_CONFIG.originX, y: DEFAULT_WORKSPACE_CONFIG.originY });
      Matter.Body.setAngle(robotRef.current, DEFAULT_WORKSPACE_CONFIG.originYaw);
      Matter.Body.setVelocity(robotRef.current, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(robotRef.current, 0);
    }
    if (uiRefs.current.hud.portb) uiRefs.current.hud.portb.innerText = '00000000';
    setPoseInputs(formatPoseInputs(
      DEFAULT_WORKSPACE_CONFIG.originX,
      DEFAULT_WORKSPACE_CONFIG.originY,
      DEFAULT_WORKSPACE_CONFIG.originYaw
    ));
    const newConfig = { ...DEFAULT_WORKSPACE_CONFIG, hardwareConfig: baseHardwareConfig };
    safeStorageSet('workspace-config', JSON.stringify(newConfig));
    setRuntimeLogs(prev => [...prev, '> Local cache cleared. Sketch and board configuration restored to defaults.']);
  };

  const rebuildKinematicChain = useCallback((buildConfig, initialX = 200, initialY = 200, initialYaw = 0) => {
    if (!engineRef.current) return;

    Object.values(endEffectorStatesRef.current).forEach((state) => {
      releaseEndEffectorState(engineRef.current, state);
    });
    
    let x = initialX;
    let y = initialY;
    let yaw = initialYaw;
    
    if (robotRef.current) {
      x = robotRef.current.position.x;
      y = robotRef.current.position.y;
      yaw = robotRef.current.angle;
      Matter.World.remove(engineRef.current.world, robotRef.current);
    }

    const w = Math.max(10, buildConfig.baseLinkW || 50);
    const h = Math.max(10, buildConfig.baseLinkH || 30);
    const chassisColor = buildConfig.baseLinkColor || DEFAULT_COLORS.base_link;
    const robotCollisionFilter = { group: ROBOT_GROUP, category: ROBOT_CATEGORY, mask: 0xffffffff };
    
    const chassis = Matter.Bodies.rectangle(0, 0, w, h, {
      render: { fillStyle: chassisColor },
      collisionFilter: robotCollisionFilter
    });
    const partsArray = [chassis];
    
    buildConfig.peripherals.forEach(p => {
      const pAngleRad = (p.angle || 0) * (Math.PI / 180);
      const pColor = p.color || DEFAULT_COLORS[p.type] || '#ffffff';
      let pW = 6, pH = 6;
      if (p.type === 'dc_motor') { pW = 14; pH = 6; }
      else if (p.type === 'ultrasonic_sensor') { pW = 6; pH = 12; }
      else if (p.type === 'grabber') { pW = 10; pH = 8; }
      else if (p.type === 'rgb_sensor') { pW = 8; pH = 10; }

      const isNonCollidingSensor =
        p.type === 'ultrasonic_sensor' ||
        p.type === 'ir_led_sensor' ||
        p.type === 'rgb_sensor';
      
      partsArray.push(Matter.Bodies.rectangle(p.offsetX, p.offsetY, pW, pH, { 
        angle: pAngleRad, 
        density: 1e-9,
        isSensor: isNonCollidingSensor,
        render: { fillStyle: pColor }, 
        collisionFilter: robotCollisionFilter
      }));
    });
    
    const robot = Matter.Body.create({ parts: partsArray, collisionFilter: robotCollisionFilter });
    robot.frictionAir = 0.1;
    Matter.Body.setInertia(robot, Infinity);
    
    const visualOffsetX = robot.position.x;
    const visualOffsetY = robot.position.y;
    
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
        Object.values(endEffectorStatesRef.current).forEach(state => {
          if (state.target === b) {
            releaseEndEffectorState(engineRef.current, state);
          }
        });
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
          isStatic: entity.isStatic, 
          angle: (entity.angle || 0) * (Math.PI / 180), 
          friction: 0.5, 
          restitution: 0.2,
          render: { fillStyle: entityColor }, 
          plugin: { id: entity.id, isGraspable: !!entity.isGraspable, w, h, isStatic: entity.isStatic, isSensor: false }
        });
        Matter.World.add(engineRef.current.world, body);
      } else {
        const needsRebuild = body.plugin.w !== w || body.plugin.h !== h || body.plugin.isStatic !== entity.isStatic;
        if (needsRebuild) {
          Object.values(endEffectorStatesRef.current).forEach(state => {
            if (state.target === body) {
              releaseEndEffectorState(engineRef.current, state);
            }
          });

          const pos = body.position;
          const angle = body.angle;
          const vel = body.velocity;
          const angVel = body.angularVelocity;
          
          Matter.World.remove(engineRef.current.world, body);
          body = Matter.Bodies.rectangle(pos.x, pos.y, w, h, {
            isStatic: entity.isStatic,
            angle: angle,
            friction: 0.5,
            restitution: 0.2,
            render: { fillStyle: entityColor },
            plugin: { id: entity.id, isGraspable: !!entity.isGraspable, w, h, isStatic: entity.isStatic, isSensor: false }
          });
          if (!entity.isStatic) {
            Matter.Body.setVelocity(body, vel);
            Matter.Body.setAngularVelocity(body, angVel);
          }
          Matter.World.add(engineRef.current.world, body);
        } else {
          body.render.fillStyle = entityColor;
          body.plugin.isGraspable = !!entity.isGraspable;
        }
      }
      nextBodies.set(entity.id, body);
    });
    sceneBodiesRef.current = nextBodies;
  }, []);

  useEffect(() => { if (engineRef.current) rebuildKinematicChain(hardwareConfig); }, [hardwareConfig, rebuildKinematicChain]);
  
  useEffect(() => {
    if (engineRef.current) {
      rebuildScenePhysics(sceneEntities);
    }
  }, [sceneEntities, rebuildScenePhysics]);

  useEffect(() => {
    if (!sceneRef.current) return;
    const oldCanvases = sceneRef.current.querySelectorAll('canvas');
    oldCanvases.forEach(c => c.remove());
    const engine = Matter.Engine.create({ positionIterations: 16, velocityIterations: 16 });
    engine.world.gravity.y = 0;
    engineRef.current = engine;
    const initWidth = sceneRef.current.clientWidth;
    const initHeight = sceneRef.current.clientHeight;
    const render = Matter.Render.create({
      element: sceneRef.current,
      engine: engine,
      options: { width: initWidth, height: initHeight, wireframes: false, background: 'transparent' }
    });
    canvasSizeRef.current = { w: initWidth, h: initHeight };
    updateEnvironmentPixelMap();
    const initConf = getWorkspaceConfig();
    let walls = [
      Matter.Bodies.rectangle(render.options.width / 2, 0, render.options.width, 20, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
      Matter.Bodies.rectangle(render.options.width / 2, render.options.height, render.options.width, 20, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
      Matter.Bodies.rectangle(0, render.options.height / 2, 20, render.options.height, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
      Matter.Bodies.rectangle(render.options.width, render.options.height / 2, 20, render.options.height, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } })
    ];
    const mouse = Matter.Mouse.create(render.canvas);
    const mouseConstraint = Matter.MouseConstraint.create(engine, { mouse: mouse, constraint: { stiffness: 0.2, render: { visible: false } } });
    mouseConstraintRef.current = mouseConstraint;
    render.mouse = mouse;
    Matter.World.add(engine.world, [mouseConstraint, ...walls]);
    rebuildKinematicChain(initConf.hardwareConfig, initConf.originX, initConf.originY, initConf.originYaw);
    rebuildScenePhysics(initConf.sceneEntities);
    
    const handleEndDrag = (event) => {
      const draggedBody = event?.body;
      if (!draggedBody) return;

      const isRobotDragged = Boolean(
        robotRef.current && (draggedBody === robotRef.current || robotRef.current.parts.includes(draggedBody))
      );

      if (isRobotDragged) {
        robotAngVelRef.current = 0;
      }

      if (!isRunningRef.current && !draggedBody.isStatic) {
        Matter.Body.setVelocity(draggedBody, { x: 0, y: 0 });
        Matter.Body.setAngularVelocity(draggedBody, 0);
      }

      if (isRunningRef.current) {
        return;
      }

      if (isRobotDragged && robotRef.current) {
        const r = robotRef.current;
        setPoseInputs(formatPoseInputs(r.position.x, r.position.y, r.angle));
        const current = getWorkspaceConfig();
        safeStorageSet('workspace-config', JSON.stringify({ ...current, originX: r.position.x, originY: r.position.y, originYaw: r.angle }));
      }
      
      let draggedEntityId = null;
      for (const [id, body] of sceneBodiesRef.current.entries()) {
        if (body === draggedBody || (body.parts && body.parts.includes(draggedBody))) {
          draggedEntityId = id;
          break;
        }
      }
      
      if (draggedEntityId) {
        setSceneEntities(prev => {
          return prev.map(e => {
            if (e.id === draggedEntityId) {
              const body = sceneBodiesRef.current.get(draggedEntityId);
              if (!body) return e;
              return { ...e, x: body.position.x, y: body.position.y, angle: body.angle * (180 / Math.PI) };
            }
            return e;
          });
        });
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
        const entity = sceneEntitiesRef.current.find(e => e.id === id);
        if (!entity) return;
        const deg = (((body.angle * (180 / Math.PI)) % 360) + 360) % 360;
        const elX = uiRefs.current.arena[`x-${id}`];
        const elY = uiRefs.current.arena[`y-${id}`];
        const elAng = uiRefs.current.arena[`ang-${id}`];
        if (elX && document.activeElement !== elX) elX.value = Math.round(body.position.x);
        if (elY && document.activeElement !== elY) elY.value = Math.round(body.position.y);
        if (elAng && document.activeElement !== elAng) elAng.value = deg.toFixed(2);
      });
    };

    const handleAfterRender = () => {
      if (!robotRef.current || !engineRef.current) return;
      const ctx = render.context;
      
      const allBodies = Matter.Composite.allBodies(engineRef.current.world);
      const validBodies = allBodies.filter(
        b => b !== robotRef.current && !robotRef.current.parts.includes(b) && !b.plugin?.isSensor
      );
      
      renderRobotAssembly(
        ctx, 
        robotRef.current, 
        hardwareConfigRef.current, 
        { 
          endEffector: endEffectorStatesRef.current, 
          optical: opticalSensorStatesRef.current, 
          ultrasonic: ultrasonicSensorStatesRef.current 
        }, 
        environmentPixelDataRef.current, 
        engineRef.current,
        validBodies
      );
    };

    Matter.Events.on(mouseConstraint, 'enddrag', handleEndDrag);
    Matter.Events.on(engine, 'afterUpdate', handleAfterUpdate);
    Matter.Events.on(render, 'afterRender', handleAfterRender);

    Matter.Render.run(render);
    
    let isActive = true;
    let idleRafId = null;
    let lastIdleTime = performance.now();
    const idleLoop = (timestamp) => {
      if (!isActive) return;
      const rawDelta = timestamp - lastIdleTime;
      lastIdleTime = timestamp;
      if (!isRunningRef.current && engineRef.current && rawDelta > 0) {
        const cappedDelta = Math.min(rawDelta, 32);
        Matter.Engine.update(engineRef.current, cappedDelta);
      }
      idleRafId = requestAnimationFrame(idleLoop);
    };
    idleRafId = requestAnimationFrame(idleLoop);
    
    let resizeTimeout;
    const resizeObserver = new ResizeObserver((entries) => {
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (
            render.canvas &&
            width > 0 &&
            height > 0 &&
            (canvasSizeRef.current.w !== width || canvasSizeRef.current.h !== height)
          ) {
            render.canvas.width = width;
            render.canvas.height = height;
            render.options.width = width;
            render.options.height = height;
            canvasSizeRef.current = { w: width, h: height };
            updateEnvironmentPixelMap();
            walls.forEach(w => Matter.World.remove(engine.world, w));
            walls = [
              Matter.Bodies.rectangle(width / 2, 0, width, 20, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
              Matter.Bodies.rectangle(width / 2, height, width, 20, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
              Matter.Bodies.rectangle(0, height / 2, 20, height, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } }),
              Matter.Bodies.rectangle(width, height / 2, 20, height, { isStatic: true, render: { fillStyle: DEFAULT_COLORS.static_body } })
            ];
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

      if (idleRafId != null) {
        cancelAnimationFrame(idleRafId);
        idleRafId = null;
      }

      if (requestRef.current != null) {
        cancelAnimationFrame(requestRef.current);
        requestRef.current = null;
      }

      isRunningRef.current = false;

      resizeObserver.disconnect();

      Matter.Events.off(mouseConstraint, "enddrag", handleEndDrag);
      Matter.Events.off(engine, "afterUpdate", handleAfterUpdate);
      Matter.Events.off(render, "afterRender", handleAfterRender);

      Matter.Render.stop(render);

      if (render.canvas) {
        render.canvas.remove();
      }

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
    rebuildKinematicChain,
    rebuildScenePhysics,
    updateEnvironmentPixelMap,
    cancelPendingCompilation,
    cancelPendingEnvironmentImage,
  ]);

  const getEntityPose = useCallback((id) => {
    const body = sceneBodiesRef.current.get(id);
    if (body) {
      return {
        x: body.position.x,
        y: body.position.y,
        angleDeg: (((body.angle * (180 / Math.PI)) % 360) + 360) % 360,
      };
    }
    const entity = sceneEntitiesRef.current.find(e => e.id === id);
    if (entity) {
      return {
        x: entity.x,
        y: entity.y,
        angleDeg: ((((Number(entity.angle) || 0) % 360) + 360) % 360),
      };
    }
    return null;
  }, []);

  const addSceneEntity = () => {
    setSceneEntities(prev => [...prev, { id: generateId(), name: 'New Rigid Body', x: 300, y: 300, w: 40, h: 40, isStatic: false, isGraspable: true, angle: 0, color: DEFAULT_COLORS.dynamic_body }]);
  };

  const removeSceneEntity = (id) => {
    setSceneEntities(prev => prev.filter(entity => entity.id !== id));
  };

  const updateSceneEntity = (id, key, value) => {
    let val = value;
    if (key !== 'name' && key !== 'isStatic' && key !== 'isGraspable' && key !== 'color') {
      if (typeof val === 'string' && val.trim() === '') return;
      val = Number(val);
      if (!Number.isFinite(val)) return;
      if (key === 'w' || key === 'h') {
        val = Math.max(5, val);
      }
    }

    const body = sceneBodiesRef.current.get(id);
    
    if (body) {
      if (key === 'x' || key === 'y') {
        const nextX = key === 'x' ? val : body.position.x;
        const nextY = key === 'y' ? val : body.position.y;
        Matter.Body.setPosition(body, { x: nextX, y: nextY });
        if (!body.isStatic) {
          Matter.Body.setVelocity(body, { x: 0, y: 0 });
          Matter.Body.setAngularVelocity(body, 0);
        }
      } else if (key === 'angle') {
        const nextAngRad = val * (Math.PI / 180);
        Matter.Body.setAngle(body, nextAngRad);
        if (!body.isStatic) {
          Matter.Body.setVelocity(body, { x: 0, y: 0 });
          Matter.Body.setAngularVelocity(body, 0);
        }
      }
    }

    setSceneEntities(prev => prev.map((entity) => {
      if (entity.id === id) {
        if (key === 'isStatic' && val === true) return { ...entity, isStatic: true, isGraspable: false };
        return { ...entity, [key]: val };
      }
      return entity;
    }));
  };

  const addPeripheral = (type) => {
    setHardwareConfig(prev => {
      const newPeripheral = { id: generateId(), type: type, offsetX: 0, offsetY: 0, angle: 0, color: DEFAULT_COLORS[type] };
      if (type === 'dc_motor') { newPeripheral.name = 'New DC Motor'; newPeripheral.pin = 9; newPeripheral.directionPin = 7; }
      else if (type === 'ultrasonic_sensor') { newPeripheral.name = 'New Ultrasonic Sensor'; newPeripheral.triggerPin = 3; newPeripheral.echoPin = 2; newPeripheral.offsetX = 25; newPeripheral.range = 400; }
      else if (type === 'ir_led_sensor') { newPeripheral.name = 'New IR LED Sensor'; newPeripheral.pin = 14; newPeripheral.ledPin = -1; newPeripheral.offsetX = 25; }
      else if (type === 'grabber') { newPeripheral.name = 'New Gripper'; newPeripheral.pin = 5; newPeripheral.offsetX = 25; }
      else if (type === 'rgb_sensor') { newPeripheral.name = 'New RGB Sensor'; newPeripheral.pinR = 14; newPeripheral.pinG = 15; newPeripheral.pinB = 16; newPeripheral.offsetX = 25; }
      return { ...prev, peripherals: [...prev.peripherals, newPeripheral] };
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
        if (key !== 'name' && key !== 'color') {
          val = Number(val);
          if (isNaN(val)) val = 0;
          if (key === 'range') val = Math.max(0, val);
        }
        return { ...p, [key]: val };
      }) 
    }));
  };

  const updateBaseLink = (key, value) => setHardwareConfig(prev => ({ ...prev, [key]: key === 'baseLinkColor' ? value : Math.max(10, Number(value) || 10) }));

  const parsePoseField = (raw, fallback) => {
    const trimmed = String(raw ?? '').trim();
    if (trimmed === '') return fallback;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  const injectPoseOverride = () => {
    if (!robotRef.current) return;
    const currentYawDeg = robotRef.current.angle * (180 / Math.PI);
    const x = parsePoseField(poseInputs.x, robotRef.current.position.x);
    const y = parsePoseField(poseInputs.y, robotRef.current.position.y);
    const yawDeg = parsePoseField(poseInputs.yaw, currentYawDeg);
    const yawRad = yawDeg * (Math.PI / 180);

    robotAngVelRef.current = 0;
    Matter.Body.setPosition(robotRef.current, { x, y });
    Matter.Body.setAngle(robotRef.current, yawRad);
    Matter.Body.setVelocity(robotRef.current, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(robotRef.current, 0);
    robotRef.current.force.x = 0;
    robotRef.current.force.y = 0;
    robotRef.current.torque = 0;

    const normalizedDeg = (((yawRad * (180 / Math.PI)) % 360) + 360) % 360;
    if (uiRefs.current.hud.x) uiRefs.current.hud.x.innerText = Math.round(x);
    if (uiRefs.current.hud.y) uiRefs.current.hud.y.innerText = Math.round(y);
    if (uiRefs.current.hud.yaw) uiRefs.current.hud.yaw.innerText = normalizedDeg.toFixed(2);

    const current = getWorkspaceConfig();
    safeStorageSet('workspace-config', JSON.stringify({ ...current, originX: x, originY: y, originYaw: yawRad }));
    setPoseInputs(formatPoseInputs(x, y, yawRad));
    setRuntimeLogs(prev => [...prev, `> Robot position updated: [X:${Math.round(x)}, Y:${Math.round(y)}, Yaw:${yawDeg}°]`]);
  };

  const hardResetSimulation = () => {
    haltSimulation();
    if (uartConsoleRef.current) uartConsoleRef.current.textContent = "";
    const conf = getWorkspaceConfig();
    setSceneEntities(conf.sceneEntities || []);
    setSceneResetKey(k => k + 1);
    clearSceneBodies();
    rebuildScenePhysics(conf.sceneEntities || []);
    robotAngVelRef.current = 0;
    if (robotRef.current) {
      Matter.Body.setPosition(robotRef.current, { x: conf.originX, y: conf.originY });
      Matter.Body.setAngle(robotRef.current, conf.originYaw);
      Matter.Body.setVelocity(robotRef.current, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(robotRef.current, 0);
    }
    if (uiRefs.current.hud.portb) uiRefs.current.hud.portb.innerText = '00000000';
    setPoseInputs(formatPoseInputs(conf.originX, conf.originY, conf.originYaw));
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
      analogValues.fill(0);
      const opticalChannelEntries = new Array(8).fill(null);
      const externalPinStates = {};
      let prevSensorExternalPins = new Set();

      const sampleMapAnalog = (x, y, angle, maxRange = 30, validBodies) => {
        let hitBody = null;
        if (validBodies) {
          for (let d = 2; d <= maxRange; d += 2) {
            const ptX = x + Math.cos(angle) * d;
            const ptY = y + Math.sin(angle) * d;
            const hits = Matter.Query.point(validBodies, { x: ptX, y: ptY });
            if (hits.length > 0) {
              hitBody = hits[0];
              break;
            }
          }
        }

        let luminance = 255;

        if (hitBody) {
          const bodyColor = hitBody.render?.fillStyle || (hitBody.plugin?.isStatic ? DEFAULT_COLORS.static_body : DEFAULT_COLORS.dynamic_body);
          const rgb = parseColorToRGB(bodyColor);
          luminance = rgb ? (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) : 0;
        } else {
          const img = environmentPixelDataRef.current;
          if (!img || !environmentMapLoadedRef.current) return 1023;
          
          const focalDist = 15;
          const sampleX = x + Math.cos(angle) * focalDist;
          const sampleY = y + Math.sin(angle) * focalDist;
          
          const ix = Math.floor(sampleX);
          const iy = Math.floor(sampleY);
          if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return 1023;
          const idx = (iy * img.width + ix) * 4;
          const r = img.data[idx];
          const g = img.data[idx + 1];
          const b = img.data[idx + 2];
          const a = img.data[idx + 3];
          if (a < 16) return 1023;
          luminance = 0.299 * r + 0.587 * g + 0.114 * b;
        }

        const value = Math.round((luminance / 255) * 1023);
        return Math.max(0, Math.min(1023, value));
      };

      const sampleMapRGB = (x, y, angle, validBodies) => {
        let hitBody = null;
        if (validBodies) {
          for (let d = 2; d <= 15; d += 2) {
            const ptX = x + Math.cos(angle) * d;
            const ptY = y + Math.sin(angle) * d;
            const hits = Matter.Query.point(validBodies, { x: ptX, y: ptY });
            if (hits.length > 0) {
              hitBody = hits[0];
              break;
            }
          }
        }

        if (hitBody) {
          const bodyColor = hitBody.render?.fillStyle || (hitBody.plugin?.isStatic ? DEFAULT_COLORS.static_body : DEFAULT_COLORS.dynamic_body);
          const rgb = parseColorToRGB(bodyColor);
          if (rgb) {
            return {
              r: Math.round((rgb.r / 255) * 1023),
              g: Math.round((rgb.g / 255) * 1023),
              b: Math.round((rgb.b / 255) * 1023)
            };
          }
          return { r: 0, g: 0, b: 0 };
        }

        const img = environmentPixelDataRef.current;
        if (!img || !environmentMapLoadedRef.current) return { r: 1023, g: 1023, b: 1023 };
        
        const focalDist = 15;
        const sampleX = x + Math.cos(angle) * focalDist;
        const sampleY = y + Math.sin(angle) * focalDist;
        
        const ix = Math.floor(sampleX);
        const iy = Math.floor(sampleY);
        if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return { r: 1023, g: 1023, b: 1023 };
        const idx = (iy * img.width + ix) * 4;
        const r = img.data[idx];
        const g = img.data[idx + 1];
        const b = img.data[idx + 2];
        const a = img.data[idx + 3];
        if (a < 16) return { r: 1023, g: 1023, b: 1023 };
        
        return {
          r: Math.round((r / 255) * 1023),
          g: Math.round((g / 255) * 1023),
          b: Math.round((b / 255) * 1023)
        };
      };

      const updateAnalogSensors = (cachedValidBodies) => {
        const robot = robotRef.current;
        if (!robot || !engineRef.current) return;
        
        const validBodies = cachedValidBodies || Matter.Composite.allBodies(engineRef.current.world).filter(
          b => b !== robot && !robot.parts.includes(b) && !b.plugin?.isSensor
        );
        
        const vOffX = robot.plugin?.visualOffsetX || 0;
        const vOffY = robot.plugin?.visualOffsetY || 0;

        const peripherals = hardwareConfigRef.current?.peripherals || [];
        analogValues.fill(0);
        opticalChannelEntries.fill(null);
        const nextSensorExternalPins = new Set();

        const cos = Math.cos(robot.angle);
        const sin = Math.sin(robot.angle);
        peripherals.forEach(p => {
          if (p.type === 'ir_led_sensor') {
            const pAngleRad = robot.angle + (p.angle || 0) * (Math.PI / 180);
            
            const localX = p.offsetX - vOffX;
            const localY = p.offsetY - vOffY;
            const sampleX = robot.position.x + localX * cos - localY * sin;
            const sampleY = robot.position.y + localX * sin + localY * cos;

            const rawReflectance = sampleMapAnalog(sampleX, sampleY, pAngleRad, 30, validBodies);
            const intensity = getOpticalLedIntensity(cpu, p);
            const value = Math.round(rawReflectance * intensity);

            if (p.pin >= 14 && p.pin <= 19) {
              const channel = p.pin - 14;
              analogValues[channel] = value;
              opticalChannelEntries[channel] = { sensor: p, rawReflectance };
            }

            const controlPin = getOpticalControlPin(p);
            if (
              Number.isInteger(p.pin) &&
              p.pin >= 0 &&
              p.pin <= 19 &&
              p.pin !== controlPin &&
              isPinInput(cpu, p.pin)
            ) {
              setExternalPin(cpu, p.pin, value >= 512, externalPinStates);
              nextSensorExternalPins.add(p.pin);
            }
          } else if (p.type === 'rgb_sensor') {
            const pAngleRad = robot.angle + (p.angle || 0) * (Math.PI / 180);
            
            const localX = p.offsetX - vOffX;
            const localY = p.offsetY - vOffY;
            const sampleX = robot.position.x + localX * cos - localY * sin;
            const sampleY = robot.position.y + localX * sin + localY * cos;
            
            const rgb = sampleMapRGB(sampleX, sampleY, pAngleRad, validBodies);
            const bindings = [
              [p.pinR, rgb.r],
              [p.pinG, rgb.g],
              [p.pinB, rgb.b],
            ];
            for (const [pin, val] of bindings) {
              if (pin >= 14 && pin <= 19) {
                analogValues[pin - 14] = val;
              } else if (Number.isInteger(pin) && pin >= 0 && pin <= 13 && isPinInput(cpu, pin)) {
                setExternalPin(cpu, pin, val >= 512, externalPinStates);
                nextSensorExternalPins.add(pin);
              }
            }
          }
        });

        for (const oldPin of prevSensorExternalPins) {
          if (!nextSensorExternalPins.has(oldPin)) {
            setExternalPin(cpu, oldPin, false, externalPinStates);
          }
        }
        prevSensorExternalPins = nextSensorExternalPins;
      };
      
      setCPUWriteHook(cpu, 0x7A, (value) => {
        const oldVal = cpu.data[0x7A];
        const aden = (value & 0x80) !== 0;
        const adsc = (value & 0x40) !== 0;
        const oldAdsc = (oldVal & 0x40) !== 0;

        let nextAdcsra = (value & 0x10)
          ? (value & ~0x10)
          : ((value & ~0x10) | (oldVal & 0x10));

        if ((value & 0x10) && typeof cpu.clearInterrupt === 'function') {
          cpu.clearInterrupt(ADC_INTERRUPT, true);
        }

        if (adsc && !oldAdsc) {
          if (!aden) {
            nextAdcsra &= ~0x40;
            cpu.data[0x7A] = nextAdcsra;
            if (typeof cpu.updateInterruptEnable === 'function') {
              cpu.updateInterruptEnable(ADC_INTERRUPT, nextAdcsra);
            }
            return true;
          }

          const channel = cpu.data[0x7C] & 0x0F;
          let val = channel < 8 ? analogValues[channel] : 0;

          const liveOptical = channel < 8 ? opticalChannelEntries[channel] : null;
          if (liveOptical) {
            val = Math.round(liveOptical.rawReflectance * getOpticalLedIntensity(cpu, liveOptical.sensor));
            analogValues[channel] = val;
          }

          const adlar = (cpu.data[0x7C] & 0x20) !== 0;
          if (adlar) {
            cpu.data[0x78] = (val << 6) & 0xff;
            cpu.data[0x79] = (val >> 2) & 0xff;
          } else {
            cpu.data[0x78] = val & 0xff;
            cpu.data[0x79] = (val >> 8) & 0x03;
          }

          nextAdcsra &= ~0x40;
          cpu.data[0x7A] = nextAdcsra;

          if (typeof cpu.setInterruptFlag === 'function') {
            cpu.setInterruptFlag(ADC_INTERRUPT);
          } else {
            cpu.data[0x7A] |= 0x10;
          }
          return true;
        }

        cpu.data[0x7A] = nextAdcsra;
        if (typeof cpu.updateInterruptEnable === 'function') {
          cpu.updateInterruptEnable(ADC_INTERRUPT, nextAdcsra);
        }
        return true;
      });
      
      let frameValidBodies = [];

      const handleUltrasonicPortChange = (port, firstPin, count) => {
        const robot = robotRef.current;
        if (!robot) return;

        const peripherals = hardwareConfigRef.current?.peripherals || [];
        const lastPin = firstPin + count - 1;

        for (let idx = 0; idx < peripherals.length; idx++) {
          const p = peripherals[idx];
          if (p.type !== 'ultrasonic_sensor') continue;

          const trigPin = p.triggerPin;
          if (!Number.isInteger(trigPin) || trigPin < firstPin || trigPin > lastPin) {
            continue;
          }

          const bit = trigPin - firstPin;
          const isTrigHigh = port.pinState(bit) === PinState.High;
          const maxRange = getUltrasonicMaxRange(p.range);

          const state = ultrasonicSensorStatesRef.current[p.id] || {
            lastTrig: false,
            lastTrigPin: trigPin,
            echoStart: 0,
            echoEnd: 0,
            lastDist: maxRange,
            lastEchoPin: p.echoPin,
            wasEchoing: null,
          };

          if (state.lastTrigPin !== trigPin) {
            state.lastTrig = isTrigHigh;
            state.lastTrigPin = trigPin;
          }

          if (state.lastTrig && !isTrigHigh) {
            const robX = robot.position.x;
            const robY = robot.position.y;
            const robCos = Math.cos(robot.angle);
            const robSin = Math.sin(robot.angle);

            const vOffX = robot.plugin?.visualOffsetX || 0;
            const vOffY = robot.plugin?.visualOffsetY || 0;
            const localX = p.offsetX - vOffX;
            const localY = p.offsetY - vOffY;
            const sensorGlobalX = robX + (localX * robCos) - (localY * robSin);
            const sensorGlobalY = robY + (localX * robSin) + (localY * robCos);
            const pAngleRad = robot.angle + (p.angle || 0) * (Math.PI / 180);

            let hitDist = maxRange;
            for (let d = 2; d <= maxRange; d += 2) {
              const pt = {
                x: sensorGlobalX + Math.cos(pAngleRad) * d,
                y: sensorGlobalY + Math.sin(pAngleRad) * d,
              };
              if (Matter.Query.point(frameValidBodies, pt).length > 0) {
                hitDist = d;
                break;
              }
            }

            state.lastDist = hitDist;
            const transducerDelayCycles = 250 * CPU_CLOCK_MHZ;
            state.echoStart = cpu.cycles + transducerDelayCycles;

            const distInCM = hitDist / PIXELS_PER_CM;
            const echoDurationMicros = distInCM * 58;
            const echoDurationCycles = echoDurationMicros * CPU_CLOCK_MHZ;
            state.echoEnd = state.echoStart + echoDurationCycles;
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
        const mismatchRatio = Math.abs(actualBaud - BAUD_RATE) / BAUD_RATE;
        if (mismatchRatio > 0.05) return;
        serialBytes.push(byte);
      };
      setSimState(true);
      setRuntimeLogs(prev => [...prev, '> Uploading sketch to virtual board...', '> Running setup()...', '> Running loop()...']);
      
      let lastFrameTime = performance.now();
      
      const executeFrame = (timestamp) => {
        if (!isRunningRef.current) return;
        try {
          const engine = engineRef.current;
          const frameRobot = robotRef.current;

          if (!engine || !frameRobot) {
            lastFrameTime = timestamp;
            requestRef.current = requestAnimationFrame(executeFrame);
            return;
          }

          const delta = Math.max(0, timestamp - lastFrameTime);
          lastFrameTime = timestamp;

          const cappedDelta = Math.min(delta, 20);
          const frameStartCycle = cpu.cycles;
          const cyclesToRun = Math.floor(
            cappedDelta * (CPU_CLOCK_HZ / 1000)
          );
          const targetCycle = frameStartCycle + cyclesToRun;

          const timeBudget = 8;
          const startTime = performance.now();

          const allBodies = Matter.Composite.allBodies(engine.world);
          const validBodies = allBodies.filter(
            body =>
              body !== frameRobot &&
              !frameRobot.parts.includes(body) &&
              !body.plugin?.isSensor
          );
          frameValidBodies = validBodies;

          const ultrasonicSensors = (hardwareConfigRef.current?.peripherals || []).filter(
            p => p.type === 'ultrasonic_sensor'
          );

          const activeUltrasonicIds = new Set(ultrasonicSensors.map(p => p.id));
          for (const [id, state] of Object.entries(ultrasonicSensorStatesRef.current)) {
            if (!activeUltrasonicIds.has(id)) {
              if (state.wasEchoing && state.lastEchoPin !== undefined) {
                setExternalPin(cpu, state.lastEchoPin, false, externalPinStates);
              }
              delete ultrasonicSensorStatesRef.current[id];
            }
          }

          updateAnalogSensors(validBodies);

          for (let i = 0; cpu.cycles < targetCycle; i++) {
            if (
              (i & 4095) === 0 &&
              performance.now() - startTime >= timeBudget
            ) {
              break;
            }

            if (i % 16 === 0 && ultrasonicSensors.length > 0) {
              const cycle = cpu.cycles;
              for (let s = 0; s < ultrasonicSensors.length; s++) {
                const sd = ultrasonicSensors[s];
                const maxRange = getUltrasonicMaxRange(sd.range);
                let state = ultrasonicSensorStatesRef.current[sd.id];
                if (!state) {
                  state = {
                    lastTrig: false,
                    lastTrigPin: sd.triggerPin,
                    echoStart: 0,
                    echoEnd: 0,
                    lastDist: maxRange,
                    lastEchoPin: sd.echoPin,
                    wasEchoing: null,
                  };
                  ultrasonicSensorStatesRef.current[sd.id] = state;
                }
                if (state.lastEchoPin !== sd.echoPin) {
                  if (state.wasEchoing && state.lastEchoPin !== undefined) {
                    setExternalPin(cpu, state.lastEchoPin, false, externalPinStates);
                  }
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

          const simulatedDelta =
            ((cpu.cycles - frameStartCycle) * 1000) / CPU_CLOCK_HZ;

          if (serialBytes.length > 0 && uartConsoleRef.current) {
            let text = serialDecoder.decode(new Uint8Array(serialBytes), { stream: true });
            if (lastSerialCharWasCR && text.startsWith('\n')) {
              text = text.slice(1);
            }
            lastSerialCharWasCR = text.endsWith('\r');
            const cleanText = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
            uartConsoleRef.current.textContent += cleanText;
            
            if (uartConsoleRef.current.textContent.length > 50000) {
              uartConsoleRef.current.textContent = uartConsoleRef.current.textContent.slice(-40000);
            }
            
            uartConsoleRef.current.scrollTop = uartConsoleRef.current.scrollHeight;
            serialBytes.length = 0;
          }
          if (uiRefs.current.hud.portb) uiRefs.current.hud.portb.innerText = cpu.data[0x25].toString(2).padStart(8, '0');
          const robot = robotRef.current;
          const mouseBody = mouseConstraintRef.current?.body;
          const isDraggingRobot = Boolean(
            robot && mouseBody && robot.parts.includes(mouseBody)
          );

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
                
                const forceMagnitude = 0.0005; 
                Matter.Body.applyForce(robot, robot.position, { 
                  x: globalVx * forceMagnitude, 
                  y: globalVy * forceMagnitude 
                });
              }

              const BASE_DELTA = 1000 / 60;
              const timeScale = simulatedDelta / BASE_DELTA;
              const targetAngVel = angularVelocity * 0.5;
              let nextAngVel = robotAngVelRef.current;

              if (angularVelocity !== 0) {
                const blendAlpha = 1 - Math.pow(1 - 0.15, timeScale);
                nextAngVel += (targetAngVel - nextAngVel) * blendAlpha;
              }

              const airDamping = Math.pow(Math.max(0, 1 - (robot.frictionAir ?? 0.1)), timeScale);
              nextAngVel *= airDamping;

              if (angularVelocity === 0 && Math.abs(nextAngVel) < 1e-7) {
                nextAngVel = 0;
              }

              robotAngVelRef.current = nextAngVel;

              if (nextAngVel !== 0) {
                Matter.Body.rotate(robot, nextAngVel * timeScale);
              }
              Matter.Body.setAngularVelocity(robot, 0);
            }
          }
          
          if (simulatedDelta > 0) {
            Matter.Engine.update(engine, simulatedDelta);
          }
          requestRef.current = requestAnimationFrame(executeFrame);
        } catch (e) {
          isRunningRef.current = false;

          if (requestRef.current != null) {
            cancelAnimationFrame(requestRef.current);
            requestRef.current = null;
          }

          setRuntimeLogs(prev => [
            ...prev,
            '> FATAL ERROR: ' + (e instanceof Error ? e.message : String(e)),
          ]);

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

    const isCurrentRequest = () =>
      compilationVersionRef.current === version &&
      compilationControllerRef.current === controller;

    let timedOut = false;

    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 30000);

    setSimState(true);

    if (uartConsoleRef.current) {
      uartConsoleRef.current.textContent = "";
    }

    setRuntimeLogs(["> Compiling sketch..."]);

    try {
      const combinedSketch = tabs.map((tab) => tab.content).join("\n");

      const response = await fetch(CROSS_COMPILER_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sketch: combinedSketch,
          board: "uno",
        }),
        signal: controller.signal,
      });

      let data = null;

      try {
        data = await response.json();
      } catch (error) {
        if (controller.signal.aborted) {
          throw error;
        }

        if (!(error instanceof SyntaxError)) {
          throw error;
        }
      }

      if (!isCurrentRequest()) return;

      if (controller.signal.aborted) {
        throw new Error("Compilation request aborted.");
      }

      if (
        !response.ok ||
        typeof data?.hex !== "string" ||
        data.hex.trim().length === 0
      ) {
        const errorMessage =
          data?.stderr ||
          data?.compilerErrors ||
          data?.message ||
          (response.ok
            ? "The compilation server returned no valid HEX program."
            : `HTTP ${response.status}`);

        setRuntimeLogs((prev) => [
          ...prev,
          "> Compilation failed:",
          String(errorMessage),
        ]);

        setSimState(false);
        return;
      }

      clearTimeout(timeoutId);

      setRuntimeLogs((prev) => [
        ...prev,
        "> Compilation successful. Uploading to virtual board...",
      ]);

      initializeVirtualCPU(data.hex);
    } catch (error) {
      if (!isCurrentRequest()) return;

      const reason = timedOut
        ? "Connection timed out."
        : error?.message || String(error);

      setRuntimeLogs((prev) => [
        ...prev,
        "> Compilation server error: " + reason,
        `> Verify the build server is running at ${CROSS_COMPILER_ENDPOINT}`,
      ]);

      setSimState(false);
    } finally {
      clearTimeout(timeoutId);

      if (isCurrentRequest()) {
        compilationControllerRef.current = null;
      }
    }
  };

  return (
    <div className={`flex flex-col h-screen w-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-sans overflow-hidden ${isDragging ? 'select-none' : ''}`}>
      {isDragging && (
        <div
          className="fixed inset-0 z-[9999]"
          style={{ cursor: dragDirection === 'vertical' ? 'col-resize' : 'row-resize' }}
        />
      )}
      
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; height: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(168, 162, 158, 0.3); border-radius: 3px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(168, 162, 158, 0.5); }
      `}</style>

      <header className="h-8 border-b border-stone-200 dark:border-stone-800 flex items-center px-2 gap-1.5 bg-stone-50 dark:bg-stone-950 shrink-0 text-[11px]">
        <button onClick={flashAndExecute} disabled={isRunning} className={`px-2 py-1 rounded flex items-center gap-1 ${isRunning ? 'bg-stone-200 text-stone-500 dark:bg-stone-800 dark:text-stone-600' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}>
          <Play size={10} fill="currentColor" /> Upload
        </button>
        <button onClick={haltSimulation} className="px-2 py-1 rounded bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 flex items-center gap-1">
          <Square size={10} fill="currentColor" /> Stop
        </button>
        <button onClick={hardResetSimulation} className="px-2 py-1 rounded bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 flex items-center gap-1">
          <RotateCcw size={10} /> Reset
        </button>
        <div className="flex-1" />
        <label className="cursor-pointer px-2 py-1 rounded hover:bg-stone-200 dark:hover:bg-stone-800 flex items-center gap-1">
          <Upload size={10}/> Import
          <input 
            type="file" 
            accept=".json,.zip" 
            className="hidden" 
            onChange={(e) => {
              const file = e.target.files[0];
              if (!file) return;
              if (file.name.toLowerCase().endsWith('.zip')) {
                importProject(e);
              } else {
                importWorkspaceConfig(e);
              }
            }} 
          />
        </label>
        <button onClick={exportProject} className="px-2 py-1 rounded hover:bg-stone-200 dark:hover:bg-stone-800 flex items-center gap-1">
          <Download size={10}/> Export
        </button>
        <button onClick={restoreFactoryDefaults} className="px-2 py-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 flex items-center gap-1">
          <RefreshCcw size={10}/> Defaults
        </button>
      </header>

      <main className="flex-1 flex overflow-hidden bg-stone-100 dark:bg-stone-900" ref={mainContainerRef}>
        <div style={{ width: `${leftWidth}%` }} ref={leftPanelRef} className="flex flex-col overflow-hidden">
          <div style={{ height: `${editorHeight}%` }} className="flex flex-col overflow-hidden border-r border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950">
            <SourceEditor 
              tabs={tabs} 
              activeTabId={validActiveTabId} 
              setActiveTabId={setActiveTabId} 
              editorTheme={editorTheme} 
              addTab={addTab} 
              closeTab={closeTab} 
              handleEditorChange={handleEditorChange} 
            />
          </div>

          <Resizer
            direction="horizontal"
            onMouseDown={(e) => handleDrag(e, setEditorHeight, 'horizontal', leftPanelRef)}
          />

          <div className="flex-1 overflow-hidden border-r border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950">
            <TelemetryConsole 
              runtimeLogs={runtimeLogs} 
              runtimeLogEndRef={runtimeLogEndRef} 
              uartConsoleRef={uartConsoleRef} 
            />
          </div>
        </div>

        <Resizer
          direction="vertical"
          onMouseDown={(e) => handleDrag(e, setLeftWidth, 'vertical', mainContainerRef)}
        />

        <div className="flex-1 flex flex-col overflow-hidden" ref={rightPanelRef}>
          <div style={{ height: `${canvasHeight}%` }} className="flex flex-col overflow-hidden">
            <PhysicsViewport 
              environmentMap={environmentMap} 
              handleMapImport={handleMapImport} 
              clearEnvironmentMap={clearEnvironmentMap} 
              sceneRef={sceneRef} 
            />
          </div>

          <Resizer
            direction="horizontal"
            onMouseDown={(e) => handleDrag(e, setCanvasHeight, 'horizontal', rightPanelRef)}
          />

          <div className="flex-1 overflow-hidden bg-stone-50 dark:bg-stone-950">
            <WorkspaceInspector 
              activeTab={activeTab} 
              setActiveTab={setActiveTab} 
              hardwareConfig={hardwareConfig} 
              updateBaseLink={updateBaseLink} 
              updatePeripheral={updatePeripheral} 
              removePeripheral={removePeripheral} 
              selectedPeripheral={selectedPeripheral} 
              setSelectedPeripheral={setSelectedPeripheral} 
              addPeripheral={addPeripheral} 
              sceneEntities={sceneEntities} 
              addSceneEntity={addSceneEntity} 
              removeSceneEntity={removeSceneEntity} 
              updateSceneEntity={updateSceneEntity} 
              getEntityPose={getEntityPose}
              injectPoseOverride={injectPoseOverride} 
              poseInputs={poseInputs}
              setPoseInputs={setPoseInputs}
              uiRefs={uiRefs} 
              sceneResetKey={sceneResetKey}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;