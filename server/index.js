import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { assemble, ISAS } from './toolchain.js';
import { Session } from './session.js';

const PORT = Number(process.env.PORT || 3001);
const RUN_STEP_CAP = 50_000;
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../client/dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

// Serves the production client build (npm start); during development Vite serves it instead.
const server = createServer(async (req, res) => {
  if (req.url === '/api/isas') {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(Object.entries(ISAS).map(([id, i]) => ({ id, label: i.label, xlen: i.xlen }))));
    return;
  }
  let file = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(DIST)) return res.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('content-type', MIME[path.extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end('Not found. During development open the Vite dev server instead.');
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

wss.on('connection', (ws) => {
  let build = null;
  let session = null;
  let running = false;
  let queue = Promise.resolve();

  const send = (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg));
  const sendSnap = (snap, extra = {}) => send({ type: 'snapshot', snap, ...extra });

  // Serialize gdb work so commands from overlapping messages never interleave.
  const enqueue = (fn) => {
    queue = queue.then(fn).catch((e) => send({ type: 'error', message: e.message }));
    return queue;
  };

  async function startSession() {
    session?.close();
    session = new Session(build);
    session.on('output', (text) => send({ type: 'output', text }));
    const snap = await session.start();
    sendSnap(snap, { reset: true });
  }

  async function runLoop(speed, breakpointLines) {
    if (!session) return;
    running = true;
    send({ type: 'status', running: true });
    const bpLines = new Set(breakpointLines);
    const bpPcs = new Set(build.instructions.filter((i) => bpLines.has(i.line)).map((i) => BigInt(i.pc)));
    let steps = 0;
    let lastSent = Date.now();
    let unsent = false;
    let stopReason = null;

    while (running && !session.finished) {
      if (steps >= RUN_STEP_CAP) {
        stopReason = `Paused after ${RUN_STEP_CAP.toLocaleString()} steps. The program may be in an infinite loop.`;
        break;
      }
      if (speed > 0) {
        const t0 = Date.now();
        const snap = await session.stepAndSnapshot();
        steps++;
        sendSnap(snap);
        if (snap.pc && bpPcs.has(BigInt(snap.pc))) break;
        await delay(Math.max(0, 1000 / speed - (Date.now() - t0)));
      } else {
        const res = await session.stepInstruction();
        steps++;
        unsent = true;
        const hit = res?.frame?.addr && bpPcs.has(BigInt(res.frame.addr));
        if (hit || session.finished || Date.now() - lastSent > 120) {
          const snap = await session.snapshot();
          snap.initialSp = '0x' + session.initialSp.toString(16);
          await session.readStack(snap);
          sendSnap(snap);
          lastSent = Date.now();
          unsent = false;
        }
        if (hit) break;
      }
    }
    if (unsent && session && !session.closed) {
      const snap = await session.snapshot();
      snap.initialSp = '0x' + session.initialSp.toString(16);
      await session.readStack(snap);
      sendSnap(snap);
    }
    running = false;
    send({ type: 'status', running: false, message: stopReason });
  }

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'assemble':
        running = false;
        enqueue(async () => {
          session?.close();
          session = null;
          const result = await assemble(msg.isa, msg.source);
          build = result.ok ? result : null;
          send({
            type: 'assembled',
            ok: result.ok,
            diagnostics: result.diagnostics,
            instructions: result.instructions || [],
            xlen: result.isa?.xlen,
          });
          if (build) await startSession();
        });
        break;
      case 'step':
        if (running) return;
        enqueue(async () => {
          if (!session || session.finished?.reason === 'exited') return;
          sendSnap(await session.stepAndSnapshot());
        });
        break;
      case 'run':
        if (running) return;
        enqueue(() => runLoop(Number(msg.speed) || 0, msg.breakpoints || []));
        break;
      case 'pause':
        running = false;
        break;
      case 'reset':
        running = false;
        enqueue(async () => {
          if (build) await startSession();
        });
        break;
      case 'stop':
        running = false;
        enqueue(async () => {
          session?.close();
          session = null;
        });
        break;
    }
  });

  ws.on('close', () => {
    running = false;
    session?.close();
  });

  send({ type: 'hello', isas: Object.entries(ISAS).map(([id, i]) => ({ id, label: i.label, xlen: i.xlen })) });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Another backend is probably still running in WSL: wsl pkill -f server/index.js`);
    process.exit(1);
  }
  throw e;
});

server.listen(PORT, '0.0.0.0', () => console.log(`RISC-V backend (WSL) listening on :${PORT}`));
