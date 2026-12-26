const express = require('express');
const cors = require('cors');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { fileURLToPath, pathToFileURL } = require('url');
const { WebSocketServer, WebSocket } = require('ws');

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

const LSP_SESSIONS_DIR = path.join(WORKSPACE_BASE, 'lsp-sessions');
const LSP_CLI_CONFIG = path.join(WORKSPACE_BASE, 'lsp-cli.yaml');
const VIRTUAL_ROOT_URI = 'file:///workspace/sketch';
const REPO_LIBRARIES_DIR = path.join(__dirname, '..', 'Libraries');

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
const activeLspSessions = new Set();
let lockTail = Promise.resolve();
let activeWarmup = null;
let activeBuilds = 0;
let hasUserBuilt = false;
let shuttingDown = false;

function runExclusive(fn) {
  const run = lockTail.then(fn, fn);
  lockTail = run.catch(() => { });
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

// ==========================================
// EXECUTABLE RESOLUTION (PORTABLE -> PATH)
// ==========================================

const EXE = process.platform === 'win32' ? '.exe' : '';
const PORTABLE_ARDUINO_DIR = path.join(__dirname, '..', 'runtime', 'arduino');
const PORTABLE_CLI = path.join(PORTABLE_ARDUINO_DIR, 'arduino-cli.exe');
const ARDUINO_CLI =
  process.env.ARDUINO_CLI_BIN || (fsSync.existsSync(PORTABLE_CLI) ? PORTABLE_CLI : 'arduino-cli');

function findExecutable(envPath, portableName, commandName) {
  if (envPath && fsSync.existsSync(envPath)) return envPath;

  const portableCandidate = path.join(PORTABLE_ARDUINO_DIR, `${portableName}${EXE}`);
  if (fsSync.existsSync(portableCandidate)) return portableCandidate;

  const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const extensions =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
      : [''];

  for (const dir of pathDirs) {
    for (const ext of extensions) {
      const candidate = path.join(dir, `${commandName}${ext}`);
      if (fsSync.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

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
      ARDUINO_CLI,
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

// ==========================================
// ARDUINO LSP WEBSOCKET BRIDGE (/lsp)
// ==========================================

async function ensureLspCliConfig() {
  let cfg = {};
  try {
    const { stdout } = await runArduinoCli(['config', 'dump', '--format', 'json'], {
      timeout: 10000
    });
    const parsed = JSON.parse(stdout);
    // arduino-cli >= 1.0 wraps output under { config: { ... } }
    cfg = parsed && typeof parsed.config === 'object' ? parsed.config : parsed || {};
  } catch (err) {
    console.warn('[LSP] Could not read arduino-cli config dump:', err.message);
  }

  const dirs = cfg.directories || {};
  let builtinLibs = dirs.builtin?.libraries || '';
  const hasRepoLibs = fsSync.existsSync(REPO_LIBRARIES_DIR);
  if (hasRepoLibs && (process.env.USE_REPO_LIBRARIES === '1' || !builtinLibs)) {
    builtinLibs = REPO_LIBRARIES_DIR;
  }

  // JSON double-quoted strings are valid YAML double-quoted scalars (safe for Windows paths/spaces)
  const lines = [];
  if (Array.isArray(cfg.board_manager?.additional_urls) && cfg.board_manager.additional_urls.length > 0) {
    lines.push('board_manager:');
    lines.push('  additional_urls:');
    for (const url of cfg.board_manager.additional_urls) {
      lines.push(`    - ${JSON.stringify(String(url))}`);
    }
  }

  const dirLines = [];
  if (dirs.data) dirLines.push(`  data: ${JSON.stringify(dirs.data)}`);
  if (dirs.downloads) dirLines.push(`  downloads: ${JSON.stringify(dirs.downloads)}`);
  if (process.env.ARDUINO_USER_DIR || dirs.user) {
    dirLines.push(`  user: ${JSON.stringify(process.env.ARDUINO_USER_DIR || dirs.user)}`);
  }
  if (builtinLibs) {
    dirLines.push('  builtin:');
    dirLines.push(`    libraries: ${JSON.stringify(builtinLibs)}`);
  }

  if (dirLines.length > 0) {
    lines.push('directories:');
    lines.push(...dirLines);
  } else {
    lines.push('directories: {}');
  }

  await fs.mkdir(WORKSPACE_BASE, { recursive: true });
  await fs.writeFile(LSP_CLI_CONFIG, lines.join('\n') + '\n', 'utf8');
  return { configPath: LSP_CLI_CONFIG, builtinLibs };
}

function writeLspMessage(stream, msg) {
  if (!stream || stream.destroyed || !stream.writable) return;
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii');
  stream.write(Buffer.concat([header, body]));
}

function createLspStdoutParser(onMessage) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const headerText = buffer.subarray(0, headerEnd).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(headerText);
      if (!match) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const contentLength = Number(match[1]);
      const bodyStart = headerEnd + 4;
      const bodyEnd = bodyStart + contentLength;
      if (buffer.length < bodyEnd) return;
      const raw = buffer.subarray(bodyStart, bodyEnd).toString('utf8');
      buffer = buffer.subarray(bodyEnd);
      try {
        onMessage(JSON.parse(raw));
      } catch (err) {
        console.warn('[LSP] Failed to parse server JSON:', err.message);
      }
    }
  };
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => { });
  } else {
    child.kill('SIGTERM');
    const timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }, 2000);
    timer.unref();
  }
}

function createUriRewriter(sessionSketchDir) {
  const realRootUri = pathToFileURL(sessionSketchDir).href.replace(/\/$/, '');
  const resolvedRoot = path.resolve(sessionSketchDir);
  const cmpRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot;
  const cmpPrefix = cmpRoot + path.sep;

  const mapStringClientToServer = (str) => {
    if (str === VIRTUAL_ROOT_URI) return realRootUri;
    if (str.startsWith(`${VIRTUAL_ROOT_URI}/`)) {
      return `${realRootUri}${str.slice(VIRTUAL_ROOT_URI.length)}`;
    }
    return str;
  };

  const mapStringServerToClient = (str) => {
    if (!str.startsWith('file://')) return str;
    try {
      const filePath = path.resolve(fileURLToPath(str));
      const cmpPath = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
      if (cmpPath === cmpRoot) return VIRTUAL_ROOT_URI;
      if (cmpPath.startsWith(cmpPrefix)) {
        const rel = path.relative(resolvedRoot, filePath);
        return `${VIRTUAL_ROOT_URI}/${rel.split(path.sep).map(encodeURIComponent).join('/')}`;
      }
    } catch {
      // Leave unrecognized URIs untouched
    }
    return str;
  };

  const rewrite = (value, fn) => {
    if (typeof value === 'string') return fn(value);
    if (Array.isArray(value)) return value.map((item) => rewrite(item, fn));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        out[fn(k)] = rewrite(v, fn);
      }
      return out;
    }
    return value;
  };

  const safeResolveSketchPath = (realUri) => {
    if (typeof realUri !== 'string' || !realUri.startsWith('file://')) return null;
    try {
      const target = path.resolve(fileURLToPath(realUri));
      const cmpTarget = process.platform === 'win32' ? target.toLowerCase() : target;
      if (!cmpTarget.startsWith(cmpPrefix)) return null;
      return target;
    } catch {
      return null;
    }
  };

  return {
    toServer: (msg) => rewrite(msg, mapStringClientToServer),
    toClient: (msg) => rewrite(msg, mapStringServerToClient),
    safeResolveSketchPath
  };
}

function attachLspWebSocketServer(httpServer) {
  const lspBin = findExecutable(
    process.env.ARDUINO_LSP_BIN,
    'arduino-language-server',
    'arduino-language-server'
  );
  const clangdBin = findExecutable(process.env.CLANGD_BIN, 'clangd', 'clangd');
  const cliBin = findExecutable(process.env.ARDUINO_CLI_BIN, 'arduino-cli', 'arduino-cli');

  if (!lspBin || !clangdBin || !cliBin) {
    console.warn('[LSP] Disabled — missing binary:', {
      'arduino-language-server': lspBin || 'NOT FOUND',
      clangd: clangdBin || 'NOT FOUND',
      'arduino-cli': cliBin || 'NOT FOUND'
    });
    console.warn(
      `[LSP] Place arduino-language-server${EXE} and clangd${EXE} in ${PORTABLE_ARDUINO_DIR} or add them to PATH.`
    );
  } else {
    console.log(`[LSP] WebSocket endpoint ready at ws://localhost:${PORT}/lsp`);
  }

  const wss = new WebSocketServer({ server: httpServer, path: '/lsp' });
  wss.on('error', (err) => {
    if (err.code !== 'EADDRINUSE') {
      console.warn('[LSP] WebSocket server error:', err.message);
    }
  });

  wss.on('connection', (ws) => {
    if (!lspBin || !clangdBin || !cliBin) {
      ws.close(1011, 'Missing arduino-language-server, clangd, or arduino-cli');
      return;
    }

    const sessionId = crypto.randomUUID();
    const sessionDir = path.join(LSP_SESSIONS_DIR, sessionId);
    const sessionSketchDir = path.join(sessionDir, 'main');
    const rewriter = createUriRewriter(sessionSketchDir);

    let child = null;
    let closed = false;
    let msgQueue = Promise.resolve();

    const cleanup = () => {
      if (closed) return;
      closed = true;
      activeLspSessions.delete(cleanup);
      if (child) killProcessTree(child);
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
      setTimeout(() => {
        fs.rm(sessionDir, { recursive: true, force: true }).catch(() => { });
      }, 400).unref();
    };
    activeLspSessions.add(cleanup);

    const readyPromise = (async () => {
      await fs.mkdir(sessionSketchDir, { recursive: true });
      await fs.writeFile(path.join(sessionSketchDir, 'main.ino'), WARMUP_SKETCH, 'utf8');
      const { configPath, builtinLibs } = await ensureLspCliConfig();

      if (closed) return;
      if (builtinLibs) {
        console.log(`[LSP:${sessionId.slice(0, 8)}] Using builtin.libraries: ${builtinLibs}`);
      }

      const fqbn = FQBN_MAP[DEFAULT_BOARD];
      child = spawn(
        lspBin,
        ['-clangd', clangdBin, '-cli', cliBin, '-cli-config', configPath, '-fqbn', fqbn],
        {
          cwd: sessionSketchDir,
          env: ARDUINO_ENV,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true
        }
      );

      child.stdin.on('error', () => { });

      const parseStdout = createLspStdoutParser((serverMsg) => {
        if (closed) return;

        // Reply directly to server-initiated requests the browser client does not implement
        if (serverMsg.id !== undefined && serverMsg.method) {
          const result = serverMsg.method === 'workspace/configuration' ? [] : null;
          writeLspMessage(child.stdin, { jsonrpc: '2.0', id: serverMsg.id, result });
          return;
        }

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(rewriter.toClient(serverMsg)));
        }
      });

      child.stdout.on('data', parseStdout);
      child.stderr.on('data', (chunk) => {
        if (process.env.LSP_DEBUG === '1') {
          process.stderr.write(`[LSP:${sessionId.slice(0, 8)}] ${chunk}`);
        }
      });

      child.on('error', (err) => {
        console.warn(`[LSP:${sessionId.slice(0, 8)}] Spawn error:`, err.message);
        cleanup();
      });

      child.on('exit', (code, signal) => {
        if (!closed) {
          console.warn(`[LSP:${sessionId.slice(0, 8)}] Exited (code=${code}, signal=${signal})`);
          cleanup();
        }
      });
    })().catch((err) => {
      console.warn(`[LSP:${sessionId.slice(0, 8)}] Init failed:`, err.message);
      cleanup();
    });

    ws.on('message', (data) => {
      msgQueue = msgQueue
        .then(async () => {
          await readyPromise;
          if (closed || !child) return;

          let parsed;
          try {
            parsed = JSON.parse(data.toString('utf8'));
          } catch {
            return;
          }

          const mapped = rewriter.toServer(parsed);
          const method = mapped.method;
          const docUri = mapped.params?.textDocument?.uri;
          const diskPath = rewriter.safeResolveSketchPath(docUri);

          if (diskPath) {
            if (method === 'textDocument/didOpen' && typeof mapped.params.textDocument.text === 'string') {
              await fs.mkdir(path.dirname(diskPath), { recursive: true });
              await fs.writeFile(diskPath, mapped.params.textDocument.text, 'utf8');
            } else if (method === 'textDocument/didChange' && Array.isArray(mapped.params.contentChanges)) {
              const lastChange = mapped.params.contentChanges[mapped.params.contentChanges.length - 1];
              if (typeof lastChange?.text === 'string') {
                await fs.mkdir(path.dirname(diskPath), { recursive: true });
                await fs.writeFile(diskPath, lastChange.text, 'utf8');
              }
            } else if (method === 'textDocument/didClose') {
              // Keep main.ino on disk so arduino-cli still recognizes the sketch folder
              if (path.basename(diskPath).toLowerCase() !== 'main.ino') {
                await fs.rm(diskPath, { force: true }).catch(() => { });
              }
            }
          }

          writeLspMessage(child.stdin, mapped);
        })
        .catch((err) => {
          console.warn(`[LSP:${sessionId.slice(0, 8)}] Message error:`, err.message);
        });
    });

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  return wss;
}

// ==========================================
// COMPILER ROUTES (UNCHANGED)
// ==========================================

async function resetBuildDir(boardKey) {
  const { buildDir } = BOARD_PATHS[boardKey];
  await fs.rm(buildDir, { recursive: true, force: true }).catch(() => { });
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
  await fs.mkdir(LSP_SESSIONS_DIR, { recursive: true });
  await ensureBoardDirs(DEFAULT_BOARD);
  await runArduinoCli(['version'], { timeout: 10000 });

  const server = app.listen(PORT, () => {
    console.log(`Arduino Compiler Server on http://localhost:${PORT}`);
    if (process.env.PORTABLE === '1' && process.platform === 'win32') {
      execFile('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { windowsHide: true }, () => { });
    }
    warmUpDefaultBoard().catch(err => console.warn('Warmup error:', err));
  });

  const wss = attachLspWebSocketServer(server);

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
    for (const cleanupLsp of activeLspSessions) {
      cleanupLsp();
    }
    wss.close();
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