import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ABI, toSigned, type Frame, type Instr } from '../model';

// A plain gdb TUI look (`layout regs`): register group on top, disassembly below, with the
// source editor beside it.

// gdb prints x8 as fp and shows pointer-like registers in hex in the natural column.
const NAMES = ABI.map((n, i) => (i === 8 ? 'fp' : n));
const POINTERS = new Set([1, 2, 3, 4, 8, 32]);

function RegisterPane({ frame, xlen }: { frame: Frame | null; xlen: number }) {
  const regs = frame?.regs ?? new Array(33).fill(0n);
  const order = [...NAMES.map((_, i) => i), 32];
  return (
    <section className="gdb-box gdb-regs" aria-label="Registers">
      <span className="gdb-title">Register group: general</span>
      <div className="gdb-reg-grid">
        {order.map((i) => {
          const v = regs[i];
          const hex = '0x' + v.toString(16);
          const natural = POINTERS.has(i) ? hex : toSigned(v, xlen).toString();
          const changed = i === 32 ? !!frame?.executed : frame?.changedRegs.has(i) ?? false;
          return (
            <div key={i} className={`gdb-reg${changed ? ' changed' : ''}${i === 32 ? ' pc' : ''}`}>
              <span>{i === 32 ? 'pc' : NAMES[i]}</span>
              <span>{hex}</span>
              <span>{natural}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const REG_NAMES = new Set([...ABI, 'fp', ...Array.from({ length: 32 }, (_, i) => `x${i}`)]);
const CSRS = new Set(['mstatus', 'mepc', 'mcause', 'mtvec', 'mtval', 'mie', 'mip', 'mscratch', 'mhartid', 'sstatus', 'sepc', 'scause', 'stvec', 'stval', 'satp', 'sscratch', 'cycle', 'time', 'instret', 'fflags', 'frm', 'fcsr']);

// Colour operands the way gdb's styled disassembly does.
function Operands({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  const re = /(<[^>]+>)|([0-9a-f]{5,}(?= <))|(-?0x[0-9a-f]+|-?\d+)|([a-z][a-z0-9.]*)|([^<a-z0-9-]+|.)/gi;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m[1]) {
      const inner = m[1].slice(1, -1);
      const plus = inner.lastIndexOf('+');
      parts.push(
        <span key={k++}>
          &lt;<span className="gdb-sym">{plus > 0 ? inner.slice(0, plus) : inner}</span>
          {plus > 0 ? inner.slice(plus) : ''}&gt;
        </span>,
      );
    } else if (m[2]) parts.push(<span key={k++} className="gdb-num">0x{m[2]}</span>);
    else if (m[3]) parts.push(<span key={k++} className="gdb-num">{m[3]}</span>);
    else if (m[4]) parts.push(<span key={k++} className={REG_NAMES.has(m[4]) || CSRS.has(m[4]) ? 'gdb-reg-name' : undefined}>{m[4]}</span>);
    else parts.push(m[0]);
  }
  return <>{parts}</>;
}

function DisasmPane({ instructions, pc, finished }: { instructions: Instr[]; pc: bigint | null; finished: boolean }) {
  // Offset of each instruction from the start of its symbol, as in <func+12>.
  const rows = useMemo(() => {
    const starts = new Map<string, bigint>();
    return instructions.map((ins) => {
      const addr = BigInt(ins.pc);
      if (ins.func && !starts.has(ins.func)) starts.set(ins.func, addr);
      const off = ins.func ? addr - starts.get(ins.func)! : 0n;
      const sp = ins.asm.indexOf(' ');
      return {
        ins,
        addr,
        where: ins.func ? (off ? `<${ins.func}+${off}>` : `<${ins.func}>`) : '',
        op: sp < 0 ? ins.asm : ins.asm.slice(0, sp),
        args: sp < 0 ? '' : ins.asm.slice(sp + 1),
      };
    });
  }, [instructions]);

  const currentRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' });
  }, [pc]);

  const whereWidth = Math.max(0, ...rows.map((r) => r.where.length));
  return (
    <section className="gdb-box gdb-asm" aria-label="Disassembly">
      <div className="gdb-asm-scroll">
        {rows.map((r) => {
          const current = !finished && pc === r.addr;
          return (
            <div key={r.ins.pc} ref={current ? currentRef : undefined} className={`gdb-line${current ? ' current' : ''}`}>
              <span className="gdb-marker">{current ? '>' : ' '}</span>
              <span className="gdb-text">
                <span className="gdb-addr">0x{r.addr.toString(16).padStart(8, '0')}</span>{' '}
                <span className="gdb-where" style={{ minWidth: `${whereWidth}ch` }}>
                  {r.where && (
                    <>
                      &lt;<span className="gdb-sym">{r.ins.func}</span>
                      {r.where.slice(r.ins.func!.length + 1, -1)}&gt;
                    </>
                  )}
                </span>
                <span className="gdb-op">{r.op}</span>
                <span className="gdb-args">
                  <Operands text={r.args} />
                </span>
              </span>
            </div>
          );
        })}
        {rows.length === 0 && <div className="gdb-line dim">[ No Assembly Available ]</div>}
      </div>
    </section>
  );
}

// Source editor on the left, gdb on the right (registers over disassembly). The editor stays
// mounted throughout so its breakpoints survive loading the program.
export function GdbView(p: { frame: Frame | null; xlen: number; instructions: Instr[]; loaded: boolean; source: ReactNode }) {
  return (
    <div className="gdb">
      <div className="source gdb-src">{p.source}</div>
      <div className="gdb-term">
        <RegisterPane frame={p.frame} xlen={p.xlen} />
        <DisasmPane
          instructions={p.loaded ? p.instructions : []}
          pc={p.frame?.regs[32] ?? null}
          finished={!!p.frame?.finished}
        />
      </div>
    </div>
  );
}
