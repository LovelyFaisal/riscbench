import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import net from 'node:net';
import readline from 'node:readline';
import { parseLine } from './mi.js';

const STACK_BELOW_SP = 96; // bytes read below sp so upcoming pushes are visible
const MAX_STACK_READ = 64 * 1024;

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// One running program: qemu-user with a gdbstub, driven by gdb-multiarch over MI.
export class Session extends EventEmitter {
  constructor(build) {
    super();
    this.build = build;
    this.xlen = build.isa.xlen;
    this.word = this.xlen / 8;
    this.token = 1;
    this.pending = new Map();
    this.stopWaiters = [];
    this.step = 0;
    this.finished = null; // { reason, exitCode?, signal? }
    this.closed = false;
  }

  async start() {
    const port = await freePort();
    this.qemu = spawn(this.build.isa.qemu, ['-g', String(port), this.build.elf], {
      cwd: this.build.dir,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.qemu.stdout.on('data', (d) => this.emit('output', d.toString()));
    this.qemu.stderr.on('data', (d) => this.emit('output', d.toString()));
    this.qemu.on('error', (e) => this.emit('output', `qemu: ${e.message}\n`));

    this.gdb = spawn('gdb-multiarch', ['--interpreter=mi3', '-q', '-nx', this.build.elf], {
      cwd: this.build.dir,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.gdb.on('error', (e) => this.emit('output', `gdb: ${e.message}\n`));
    readline.createInterface({ input: this.gdb.stdout }).on('line', (l) => this.onLine(l));

    await this.cmd('-gdb-set confirm off');
    await this.cmd('-gdb-set pagination off');

    let connected = false;
    for (let i = 0; i < 40 && !connected; i++) {
      try {
        await this.cmd(`-target-select remote 127.0.0.1:${port}`);
        connected = true;
      } catch {
        await delay(50);
      }
    }
    if (!connected) throw new Error('Could not connect gdb to qemu');

    const snap = await this.snapshot();
    this.initialSp = BigInt(snap.regs[2]);
    snap.initialSp = '0x' + this.initialSp.toString(16);
    await this.readStack(snap);
    return snap;
  }

  onLine(line) {
    let rec;
    try {
      rec = parseLine(line);
    } catch {
      return;
    }
    if (rec.type === 'result' && rec.token != null && this.pending.has(rec.token)) {
      const { resolve, reject } = this.pending.get(rec.token);
      this.pending.delete(rec.token);
      if (rec.cls === 'error') reject(new Error(rec.results.msg || 'gdb error'));
      else resolve(rec);
    } else if (rec.type === 'exec' && rec.cls === 'stopped') {
      const waiters = this.stopWaiters;
      this.stopWaiters = [];
      waiters.forEach((w) => w(rec.results));
    }
  }

  cmd(text) {
    if (this.closed) return Promise.reject(new Error('session closed'));
    const token = this.token++;
    return new Promise((resolve, reject) => {
      this.pending.set(token, { resolve, reject });
      this.gdb.stdin.write(`${token}${text}\n`);
    });
  }

  waitStopped() {
    return new Promise((resolve) => this.stopWaiters.push(resolve));
  }

  // Execute exactly one machine instruction. Returns the *stopped record.
  async stepInstruction() {
    if (this.finished) return null;
    const stopped = this.waitStopped();
    await this.cmd('-exec-step-instruction');
    const res = await stopped;
    this.step++;
    if (res.reason && res.reason.startsWith('exited')) {
      this.finished = { reason: 'exited', exitCode: res['exit-code'] ? parseInt(res['exit-code'], 8) : 0 };
    } else if (res.reason === 'signal-received') {
      this.finished = { reason: 'signal', signal: res['signal-name'], meaning: res['signal-meaning'] };
    }
    return res;
  }

  async snapshot() {
    // After the process exits there is no CPU state left to read; the client keeps the last one.
    if (this.finished?.reason === 'exited') return { step: this.step, regs: null, pc: null, finished: this.finished };
    const regs = new Array(33).fill('0x0');
    const r = await this.cmd('-data-list-register-values x ' + Array.from({ length: 33 }, (_, i) => i).join(' '));
    for (const { number, value } of r.results['register-values']) {
      const n = Number(number);
      if (n <= 32) regs[n] = value;
    }
    return { step: this.step, regs, pc: regs[32], finished: this.finished };
  }

  async readStack(snap) {
    if (!snap.regs) return;
    const sp = BigInt(snap.regs[2]);
    let lo = sp - BigInt(STACK_BELOW_SP);
    let hi = this.initialSp + BigInt(this.word);
    if (hi <= lo) hi = lo + BigInt(STACK_BELOW_SP * 2);
    if (hi - lo > BigInt(MAX_STACK_READ)) hi = lo + BigInt(MAX_STACK_READ);
    lo -= lo % BigInt(this.word);
    try {
      const r = await this.cmd(`-data-read-memory-bytes 0x${lo.toString(16)} ${Number(hi - lo)}`);
      const block = r.results.memory[0];
      snap.mem = { base: block.begin, hex: block.contents };
    } catch (e) {
      snap.mem = { base: '0x' + lo.toString(16), hex: '', error: e.message };
    }
  }

  async stepAndSnapshot() {
    await this.stepInstruction();
    const snap = await this.snapshot();
    snap.initialSp = '0x' + this.initialSp.toString(16);
    await this.readStack(snap);
    return snap;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const { reject } of this.pending.values()) reject(new Error('session closed'));
    this.pending.clear();
    try { this.gdb?.stdin.end('-gdb-exit\n'); } catch {}
    setTimeout(() => {
      try { this.gdb?.kill('SIGKILL'); } catch {}
    }, 300);
    try { this.qemu?.kill('SIGKILL'); } catch {}
  }
}
