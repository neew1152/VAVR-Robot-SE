const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const app = express();
app.disable('x-powered-by');
app.set('etag', false);
app.use(cors());

const jsonParser = express.json({ limit: '512kb' });

const FQBN_MAP = {
  uno: 'arduino:avr:uno',
  nano: 'arduino:avr:nano',
  mega: 'arduino:avr:mega',
  leonardo: 'arduino:avr:leonardo'
};

const DEFAULT_BOARD = 'uno';
const WARMUP_BOARD = process.env.WARMUP_BOARD || DEFAULT_BOARD;

const WORKSPACE_BASE =
  process.env.WORKSPACE_DIR || path.join(os.tmpdir(), 'arduino-compiler-workspace');
const SKETCH_DIR = path.join(WORKSPACE_BASE, 'sketch');
const SKETCH_FILE = path.join(SKETCH_DIR, 'sketch.ino');
const WARMUP_SKETCH = 'void setup() {}\nvoid loop() {}\n';

const BOARD_PATHS = {};
for (const [key, fqbn] of Object.entries(FQBN_MAP)) {
  const safe = fqbn.replace(/:/g, '_');
  BOARD_PATHS[key] = {
    fqbn,
    buildDir: path.join(WORKSPACE_BASE, 'build', safe),
    cacheDir: path.join(WORKSPACE_BASE, 'cache', safe)
  };
}

const ARDUINO_ENV = {
  ...process.env,
  ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false',
  ARDUINO_METRICS_ENABLED: 'false',
  ARDUINO_OUTPUT_NO_COLOR: 'true'
};

const ERR_TIMEOUT = JSON.stringify({ message: 'Compilation timed out' });
const ERR_CLI_MISSING = JSON.stringify({ message: 'arduino-cli not found in PATH.' });

const MAX_CACHE_ENTRIES = 16;
const buildCache = new Map();

function cacheKey(board, sketch) {
  const hash = crypto.createHash('sha1').update(sketch).digest('hex');
  return `${board}:${hash}`;
}

function cacheGet(key) {
  const value = buildCache.get(key);
  if (value === undefined) return undefined;
  buildCache.delete(key);
  buildCache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (buildCache.has(key)) {
    buildCache.delete(key);
  } else if (buildCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = buildCache.keys().next().value;
    buildCache.delete(oldest);
  }
  buildCache.set(key, value);
}

const readyBoards = new Set();
const activeControllers = new Set();
let lockTail = Promise.resolve();
let activeWarmup = null;
let activeBuilds = 0;
let hasUserBuilt = false;
let shuttingDown = false;

function runExclusive(fn) {
  const run = lockTail.then(fn, fn);
  lockTail = run.catch(() => {});
  return run;
}

async function ensureBoardDirs(boardKey) {
  if (readyBoards.has(boardKey)) return;
  const paths = BOARD_PATHS[boardKey];
  await Promise.all([
    fs.mkdir(paths.buildDir, { recursive: true }),
    fs.mkdir(paths.cacheDir, { recursive: true })
  ]);
  readyBoards.add(boardKey);
}

function buildCompileArgs(paths) {
  return [
    'compile',
    '--fqbn', paths.fqbn,
    '--build-path', paths.buildDir,
    '--build-cache-path', paths.cacheDir,
    '--no-color',
    '--warnings', 'default',
    SKETCH_DIR
  ];
}

const PORTABLE_CLI = path.join(__dirname, '..', 'runtime', 'arduino', 'arduino-cli.exe');
const ARDUINO_CLI = fsSync.existsSync(PORTABLE_CLI) ? PORTABLE_CLI : 'arduino-cli';

function runArduinoCli(args, { timeout = 60000, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.aborted = true;
      return reject(err);
    }

    let aborted = false;
    let killTimer = null;

    const child = execFile(
      'ARDUINO_CLI',
      args,
      {
        timeout,
        maxBuffer: 10 * 1024 * 1024,
        encoding: 'utf8',
        env: ARDUINO_ENV
      },
      (err, stdout, stderr) => {
        if (killTimer) clearTimeout(killTimer);
        signal?.removeEventListener('abort', onAbort);
        if (err) {
          if (aborted) err.aborted = true;
          return reject(err);
        }
        resolve({ stdout, stderr });
      }
    );

    function onAbort() {
      aborted = true;
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
        killTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) {
            child.kill('SIGKILL');
          }
        }, 2000);
        killTimer.unref();
      }
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function resetBuildDir(boardKey) {
  const { buildDir } = BOARD_PATHS[boardKey];
  await fs.rm(buildDir, { recursive: true, force: true }).catch(() => {});
  await fs.mkdir(buildDir, { recursive: true }).catch(() => {
    readyBoards.delete(boardKey);
  });
}

async function readHexOutput(buildDir) {
  const expectedHexPath = path.join(buildDir, 'sketch.ino.hex');
  try {
    return await fs.readFile(expectedHexPath, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    const files = await fs.readdir(buildDir);
    const hexFileName =
      files.find(f => f.endsWith('.hex') && !f.endsWith('.with_bootloader.hex')) ||
      files.find(f => f.endsWith('.hex'));

    if (!hexFileName) {
      throw new Error('Compilation succeeded but .hex file was not found.');
    }
    return fs.readFile(path.join(buildDir, hexFileName), 'utf8');
  }
}

async function compileAndCache(boardKey, sketch, key, signal) {
  const paths = BOARD_PATHS[boardKey];

  try {
    await ensureBoardDirs(boardKey);
    await fs.writeFile(SKETCH_FILE, sketch, 'utf8');

    const { stdout, stderr } = await runArduinoCli(buildCompileArgs(paths), {
      timeout: 60000,
      signal
    });

    const hexData = await readHexOutput(paths.buildDir);
    const payload = JSON.stringify({ hex: hexData, stdout, stderr });
    cacheSet(key, payload);

    return { status: 200, body: payload };
  } catch (err) {
    if (err.killed || err.signal) {
      await resetBuildDir(boardKey);
    }

    if (err.aborted) {
      return { aborted: true };
    }

    if (err.killed || err.signal === 'SIGTERM') {
      return { status: 408, body: ERR_TIMEOUT };
    }

    if (err.signal) {
      return {
        status: 500,
        body: JSON.stringify({ message: `Compilation interrupted (${err.signal})` })
      };
    }

    if (err.code === 'ENOENT') {
      return { status: 500, body: ERR_CLI_MISSING };
    }

    if (typeof err.code === 'number') {
      return {
        status: 400,
        body: JSON.stringify({
          message: 'Compilation failed',
          stderr: err.stderr || '',
          stdout: err.stdout || ''
        })
      };
    }

    console.error('Build error:', err);
    return {
      status: 500,
      body: JSON.stringify({ message: 'Internal server error', error: err.message })
    };
  }
}

async function isBoardWarm(paths) {
  try {
    await Promise.all([
      fs.access(path.join(paths.buildDir, 'build.options.json')),
      fs.access(path.join(paths.buildDir, 'core', 'core.a'))
    ]);
    return true;
  } catch {
    return false;
  }
}

async function warmUpDefaultBoard() {
  if (WARMUP_BOARD === 'none' || !Object.hasOwn(BOARD_PATHS, WARMUP_BOARD)) {
    return;
  }

  const paths = BOARD_PATHS[WARMUP_BOARD];
  if (await isBoardWarm(paths)) {
    return;
  }

  const controller = new AbortController();
  const warmupState = { boardKey: WARMUP_BOARD, controller };
  activeWarmup = warmupState;

  try {
    await runExclusive(async () => {
      if (shuttingDown || controller.signal.aborted || activeBuilds > 0 || hasUserBuilt) {
        return;
      }
      if (await isBoardWarm(paths)) return;

      activeControllers.add(controller);
      try {
        if (shuttingDown) controller.abort();
        await ensureBoardDirs(WARMUP_BOARD);
        await fs.writeFile(SKETCH_FILE, WARMUP_SKETCH, 'utf8');
        await runArduinoCli(buildCompileArgs(paths), {
          timeout: 60000,
          signal: controller.signal
        });
      } catch (err) {
        if (err.killed || err.signal) {
          await resetBuildDir(WARMUP_BOARD);
        }
        if (!err.aborted) {
          console.warn(`Warmup skipped for ${WARMUP_BOARD}:`, err.message);
        }
      } finally {
        activeControllers.delete(controller);
      }
    });
  } finally {
    if (activeWarmup === warmupState) {
      activeWarmup = null;
    }
  }
}

app.post('/build', jsonParser, async (req, res) => {
  const { sketch, board } = req.body || {};

  if (!sketch || typeof sketch !== 'string') {
    return res.status(400).json({ message: 'Missing or invalid sketch code' });
  }

  hasUserBuilt = true;

  const boardKey =
    typeof board === 'string' && Object.hasOwn(FQBN_MAP, board) ? board : DEFAULT_BOARD;
  const key = cacheKey(boardKey, sketch);

  const cachedPayload = cacheGet(key);
  if (cachedPayload !== undefined) {
    return res.status(200).type('application/json').send(cachedPayload);
  }

  const controller = new AbortController();
  let clientClosed = false;

  const onClose = () => {
    if (!res.writableEnded) {
      clientClosed = true;
      controller.abort();
    }
  };
  res.on('close', onClose);
  activeBuilds++;

  if (activeWarmup && activeWarmup.boardKey !== boardKey) {
    activeWarmup.controller.abort();
  }

  try {
    const outcome = await runExclusive(async () => {
      if (clientClosed || shuttingDown || res.writableEnded) {
        return { aborted: true };
      }

      const cachedAfterWait = cacheGet(key);
      if (cachedAfterWait !== undefined) {
        return { status: 200, body: cachedAfterWait };
      }

      activeControllers.add(controller);
      try {
        if (shuttingDown) controller.abort();
        return await compileAndCache(boardKey, sketch, key, controller.signal);
      } finally {
        activeControllers.delete(controller);
      }
    });

    if (clientClosed || outcome.aborted || res.writableEnded) {
      return;
    }
    return res.status(outcome.status).type('application/json').send(outcome.body);
  } finally {
    activeBuilds--;
    res.off('close', onClose);
  }
});

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON payload' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Payload too large' });
  }
  return next(err);
});

const DIST_DIR = path.join(__dirname, '..', 'dist');
if (fsSync.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
}

app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = Number(process.env.PORT) || 8080;

async function init() {
  await fs.mkdir(SKETCH_DIR, { recursive: true });
  await ensureBoardDirs(DEFAULT_BOARD);
  await runArduinoCli(['version'], { timeout: 10000 });

  const server = app.listen(PORT, () => {
    console.log(`Arduino Compiler Server on http://localhost:${PORT}`);
    if (process.env.PORTABLE === '1' && process.platform === 'win32') {
      execFile('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { windowsHide: true }, () => {});
    }
    warmUpDefaultBoard().catch(err => console.warn('Warmup error:', err));
  });

  server.on('error', err => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Close the other VAVR-Robot-SE window and try again.`);
      process.exit(1);
    }
    throw err;
  });

  const shutdown = () => {
    shuttingDown = true;
    for (const controller of activeControllers) {
      controller.abort();
    }
    server.closeIdleConnections?.();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

init().catch(err => {
  console.error('Failed to initialize:', err);
  process.exit(1);
});