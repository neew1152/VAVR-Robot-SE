const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const util = require('util');

const execFileAsync = util.promisify(execFile);
const app = express();

app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '512kb' }));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON payload' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Payload too large' });
  }
  return next(err);
});

const FQBN_MAP = {
  uno: 'arduino:avr:uno',
  nano: 'arduino:avr:nano',
  mega: 'arduino:avr:mega',
  leonardo: 'arduino:avr:leonardo'
};

const WORKSPACE_BASE = path.join(os.tmpdir(), 'arduino-compiler-workspace');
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

const MAX_CACHE_ENTRIES = 50;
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

const inFlight = new Map();
let queueTail = Promise.resolve();
let pendingUserBuilds = 0;
let shuttingDown = false;

function enqueueExclusive(fn) {
  const run = queueTail.then(fn, fn);
  queueTail = run.catch(() => {});
  return run;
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

async function compileAndCache(boardKey, sketch, key) {
  const paths = BOARD_PATHS[boardKey];

  try {
    await fs.writeFile(SKETCH_FILE, sketch, 'utf8');

    const { stdout, stderr } = await execFileAsync('arduino-cli', [
      'compile',
      '--fqbn', paths.fqbn,
      '--build-path', paths.buildDir,
      '--build-cache-path', paths.cacheDir,
      '--no-color',
      '--warnings', 'default',
      SKETCH_DIR
    ], {
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
      encoding: 'utf8'
    });

    const hexData = await readHexOutput(paths.buildDir);
    const payload = JSON.stringify({ hex: hexData, stdout, stderr });
    cacheSet(key, payload);

    return { status: 200, body: payload };
  } catch (err) {
    if (err.killed || err.signal) {
      await fs.rm(paths.buildDir, { recursive: true, force: true }).catch(() => {});
      await fs.mkdir(paths.buildDir, { recursive: true }).catch(() => {});

      if (err.killed || err.signal === 'SIGTERM') {
        return { status: 408, body: JSON.stringify({ message: 'Compilation timed out' }) };
      }
      return {
        status: 500,
        body: JSON.stringify({ message: `Compilation interrupted (${err.signal})` })
      };
    }

    if (err.code === 'ENOENT') {
      return { status: 500, body: JSON.stringify({ message: 'arduino-cli not found in PATH.' }) };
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

async function warmUpBoards() {
  const boards = Object.keys(FQBN_MAP);
  let i = 0;

  while (i < boards.length && !shuttingDown) {
    if (pendingUserBuilds > 0) {
      await queueTail;
      continue;
    }

    const boardKey = boards[i];
    const paths = BOARD_PATHS[boardKey];

    if (await isBoardWarm(paths)) {
      i++;
      continue;
    }

    let skippedForUser = false;
    await enqueueExclusive(async () => {
      if (shuttingDown || pendingUserBuilds > 0) {
        skippedForUser = true;
        return;
      }
      if (await isBoardWarm(paths)) return;

      await fs.writeFile(SKETCH_FILE, WARMUP_SKETCH, 'utf8');
      await execFileAsync('arduino-cli', [
        'compile',
        '--fqbn', paths.fqbn,
        '--build-path', paths.buildDir,
        '--build-cache-path', paths.cacheDir,
        '--no-color',
        SKETCH_DIR
      ], {
        timeout: 60000,
        maxBuffer: 10 * 1024 * 1024,
        encoding: 'utf8'
      });
    }).catch(err => {
      console.warn(`Warmup skipped for ${boardKey}:`, err.message);
    });

    if (!skippedForUser) {
      i++;
    }
  }
}

app.post('/build', async (req, res) => {
  const { sketch, board } = req.body || {};

  if (!sketch || typeof sketch !== 'string') {
    return res.status(400).json({ message: 'Missing or invalid sketch code' });
  }

  const boardKey =
    typeof board === 'string' && Object.hasOwn(FQBN_MAP, board) ? board : 'uno';
  const key = cacheKey(boardKey, sketch);

  const cachedPayload = cacheGet(key);
  if (cachedPayload !== undefined) {
    return res.status(200).type('application/json').send(cachedPayload);
  }

  let entry = inFlight.get(key);
  if (!entry) {
    entry = { waiters: 0, promise: null };
    inFlight.set(key, entry);
    pendingUserBuilds++;

    entry.promise = enqueueExclusive(async () => {
      try {
        if (entry.waiters === 0) {
          return { aborted: true };
        }
        return await compileAndCache(boardKey, sketch, key);
      } finally {
        inFlight.delete(key);
        pendingUserBuilds--;
      }
    });
  }

  entry.waiters++;
  let activeWaiter = true;

  const onClose = () => {
    if (activeWaiter && !res.writableEnded) {
      activeWaiter = false;
      entry.waiters--;
    }
  };
  res.on('close', onClose);

  try {
    const outcome = await entry.promise;
    if (!activeWaiter || outcome.aborted || res.writableEnded) {
      return;
    }
    return res.status(outcome.status).type('application/json').send(outcome.body);
  } finally {
    res.off('close', onClose);
    if (activeWaiter) {
      activeWaiter = false;
      entry.waiters--;
    }
  }
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

const PORT = Number(process.env.PORT) || 8080;

async function init() {
  await fs.mkdir(SKETCH_DIR, { recursive: true });
  await Promise.all(
    Object.values(BOARD_PATHS).flatMap(p => [
      fs.mkdir(p.buildDir, { recursive: true }),
      fs.mkdir(p.cacheDir, { recursive: true })
    ])
  );

  await execFileAsync('arduino-cli', ['version'], { timeout: 10000 });

  const server = app.listen(PORT, () => {
    console.log(`Arduino Compiler Server on http://localhost:${PORT}`);
    warmUpBoards().catch(err => console.warn('Warmup error:', err));
  });

  const shutdown = () => {
    shuttingDown = true;
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

init().catch(err => {
  console.error('Failed to initialize:', err);
  process.exit(1);
});