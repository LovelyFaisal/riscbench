// Shared types and the logic that turns raw backend snapshots into renderable frames.

export type Finished = { reason: 'exited'; exitCode: number } | { reason: 'signal'; signal: string; meaning: string };

export interface RawSnap {
  step: number;
  regs: string[] | null;
  pc: string | null;
  initialSp?: string;
  mem?: { base: string; hex: string; error?: string };
  finished: Finished | null;
}

export interface Instr {
  pc: string;
  hex: string;
  asm: string;
  line: number | null;
  func: string | null;
}

// One function's region of the stack: [low, high). Built by watching sp move.
export interface StackFrame {
  id: number;
  func: string;
  low: bigint;
  high: bigint;
  depth: number; // call depth when the frame was allocated
}

export interface Diagnostic {
  line: number | null;
  severity: 'error' | 'warning';
  message: string;
}

export interface Isa {
  id: string;
  label: string;
  xlen: number;
}

export type PadKey = string; // "reg:5", "pc", "mem:0x7ff0"

export interface Trace {
  from: PadKey;
  to: PadKey;
  label: string;
}

export interface Frame {
  step: number;
  regs: bigint[]; // x0..x31, pc at [32]
  initialSp: bigint;
  memBase: bigint;
  mem: Uint8Array;
  finished: Finished | null;
  executed: Instr | null; // instruction that produced this frame
  traces: Trace[];
  origins: Map<bigint, string>; // stack word -> register it was last stored from
  changedRegs: Set<number>;
  changedWords: Set<bigint>;
  callFrames: StackFrame[]; // oldest first
  depth: number;
  nextFrameId: number;
}

export const ABI = [
  'zero', 'ra', 'sp', 'gp', 'tp', 't0', 't1', 't2', 's0', 's1',
  'a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7',
  's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11',
  't3', 't4', 't5', 't6',
];

export function regIndex(name: string): number {
  if (name === 'fp') return 8;
  const x = /^x(\d+)$/.exec(name);
  if (x) return Number(x[1]);
  return ABI.indexOf(name);
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

export function readWord(frame: Pick<Frame, 'mem' | 'memBase'>, addr: bigint, bytes: number): bigint | null {
  const off = Number(addr - frame.memBase);
  if (off < 0 || off + bytes > frame.mem.length) return null;
  let v = 0n;
  for (let i = bytes - 1; i >= 0; i--) v = (v << 8n) | BigInt(frame.mem[off + i]);
  return v;
}

const STORE = /^(?:c\.)?(sb|sh|sw|sd)\s+(\w+),(-?\d+)\((\w+)\)$/;
const LOAD = /^(?:c\.)?(lb|lh|lw|ld|lbu|lhu|lwu)\s+(\w+),(-?\d+)\((\w+)\)$/;
const MOVE = /^(?:c\.)?mv\s+(\w+),(\w+)$/;

// Work out what data moved during the step that ran `ins` with register state `before`.
function detectTraces(ins: Instr, before: bigint[], after: bigint[], word: number, mask: bigint): Trace[] {
  const asm = ins.asm;
  let m = STORE.exec(asm);
  if (m) {
    const src = regIndex(m[2]);
    const base = regIndex(m[4]);
    if (src < 0 || base < 0) return [];
    const addr = (before[base] + BigInt(m[3])) & mask;
    const aligned = addr - (addr % BigInt(word));
    return [{ from: `reg:${src}`, to: `mem:0x${aligned.toString(16)}`, label: asm }];
  }
  m = LOAD.exec(asm);
  if (m) {
    const dst = regIndex(m[2]);
    const base = regIndex(m[4]);
    if (dst < 0 || base < 0) return [];
    const addr = (before[base] + BigInt(m[3])) & mask;
    const aligned = addr - (addr % BigInt(word));
    return [{ from: `mem:0x${aligned.toString(16)}`, to: `reg:${dst}`, label: asm }];
  }
  m = MOVE.exec(asm);
  if (m) {
    const dst = regIndex(m[1]);
    const src = regIndex(m[2]);
    if (dst > 0 && src >= 0) return [{ from: `reg:${src}`, to: `reg:${dst}`, label: asm }];
  }
  // objdump prints jumps that discard the link as j/jr, so any jal/jalr links ra: it is a call.
  if (/^(c\.)?(jal|jalr)\b/.test(asm) && !/^(c\.)?jalr?\s+(zero|x0),/.test(asm)) return [{ from: 'pc', to: 'reg:1', label: asm }];
  if (/^(c\.)?(ret|jr\s+ra)\b/.test(asm)) return [{ from: 'reg:1', to: 'pc', label: asm }];
  return [];
}

export function buildFrame(raw: RawSnap, prev: Frame | null, byPc: Map<bigint, Instr>, xlen: number): Frame {
  const word = xlen / 8;
  const mask = (1n << BigInt(xlen)) - 1n;
  const regs = raw.regs ? raw.regs.map((v) => BigInt(v) & mask) : prev ? prev.regs : new Array(33).fill(0n);
  const initialSp = raw.initialSp ? BigInt(raw.initialSp) : prev?.initialSp ?? 0n;
  const mem = raw.mem ? hexToBytes(raw.mem.hex) : prev?.mem ?? new Uint8Array();
  const memBase = raw.mem ? BigInt(raw.mem.base) : prev?.memBase ?? 0n;

  const frame: Frame = {
    step: raw.step,
    regs,
    initialSp,
    memBase,
    mem,
    finished: raw.finished,
    executed: null,
    traces: [],
    origins: prev ? prev.origins : new Map(),
    changedRegs: new Set(),
    changedWords: new Set(),
    callFrames: prev ? prev.callFrames : [],
    depth: prev ? prev.depth : 0,
    nextFrameId: prev ? prev.nextFrameId : 1,
  };
  if (!prev) return frame;

  const executed = byPc.get(prev.regs[32]) ?? null;
  frame.executed = executed;
  if (raw.regs) {
    for (let i = 1; i < 32; i++) if (regs[i] !== prev.regs[i]) frame.changedRegs.add(i);
  }

  // Compare stack words visible in both reads.
  const lo = memBase > prev.memBase ? memBase : prev.memBase;
  const endA = memBase + BigInt(mem.length);
  const endB = prev.memBase + BigInt(prev.mem.length);
  const hi = endA < endB ? endA : endB;
  for (let a = lo - (lo % BigInt(word)); a + BigInt(word) <= hi; a += BigInt(word)) {
    if (a < lo) continue;
    const x = readWord(frame, a, word);
    const y = readWord(prev, a, word);
    if (x !== null && y !== null && x !== y) frame.changedWords.add(a);
  }

  if (executed && raw.regs) {
    frame.traces = detectTraces(executed, prev.regs, regs, word, mask);
    if (frame.traces.some((t) => t.from === 'pc' && t.to === 'reg:1')) frame.depth++;
    if (frame.traces.some((t) => t.from === 'reg:1' && t.to === 'pc')) frame.depth = Math.max(0, frame.depth - 1);
    trackFrames(frame, prev, executed);
    const store = frame.traces.find((t) => t.from.startsWith('reg:') && t.to.startsWith('mem:'));
    if (store) {
      if (frame.origins === prev.origins) frame.origins = new Map(prev.origins);
      frame.origins.set(BigInt(store.to.slice(4)), ABI[Number(store.from.slice(4))]);
    }
  }
  return frame;
}

// sp going down allocates stack space: a new frame if we are in a newer call, otherwise the
// current frame grows. sp going up frees space: frames above sp disappear, the top one shrinks.
function trackFrames(frame: Frame, prev: Frame, executed: Instr) {
  const oldSp = prev.regs[2];
  const newSp = frame.regs[2];
  if (newSp === oldSp) return;
  let frames = prev.callFrames;
  if (newSp < oldSp) {
    const top = frames[frames.length - 1];
    if (top && top.depth === frame.depth) {
      frames = [...frames.slice(0, -1), { ...top, low: newSp }];
    } else {
      frames = [...frames, { id: frame.nextFrameId++, func: executed.func ?? 'frame', low: newSp, high: oldSp, depth: frame.depth }];
    }
    // Freshly allocated memory holds nothing the program saved yet.
    frame.origins = new Map(prev.origins);
    for (const addr of frame.origins.keys()) if (addr >= newSp && addr < oldSp) frame.origins.delete(addr);
  } else {
    frames = frames.filter((f) => f.high > newSp).map((f) => (f.low < newSp ? { ...f, low: newSp } : f));
  }
  frame.callFrames = frames;
}

export function toHex(v: bigint, xlen: number): string {
  return v.toString(16).padStart(xlen / 4, '0');
}

export function toSigned(v: bigint, xlen: number): bigint {
  const sign = 1n << BigInt(xlen - 1);
  return v & sign ? v - (1n << BigInt(xlen)) : v;
}
