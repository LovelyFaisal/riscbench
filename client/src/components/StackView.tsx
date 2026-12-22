import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { readWord, toHex, toSigned, type Frame } from '../model';
import type { NumberFormat } from './RegisterView';
import { Odometer, SPRING, useAnim, useGlow, usePad } from './motionKit';

const ROW_H = 32;
const FREE_ROWS = 2;

type Order = 'pile' | 'memory';

interface Row {
  addr: bigint;
  value: bigint | null;
  saved?: string; // register the program stored here
  note?: string;
  changed: boolean;
  isSp: boolean;
  isFp: boolean;
}

interface Block {
  key: string;
  kind: 'base' | 'frame' | 'free';
  title: string;
  sub?: string;
  size?: bigint;
  current?: boolean;
  rows: Row[]; // memory order: high address first
}

export function compactValue(v: bigint, xlen: number, format: NumberFormat) {
  if (format === 'dec') return toSigned(v, xlen).toString();
  return '0x' + v.toString(16);
}

function describe(row: Row) {
  if (row.note !== undefined) return <span className="slot-note">{row.note}</span>;
  if (!row.saved) return <span className="slot-note">not written yet</span>;
  const what = row.saved === 'ra' ? 'return address' : row.saved === 's0' ? 'saved frame pointer' : 'saved';
  return (
    <>
      {what} <code className="reg-chip">{row.saved}</code>
    </>
  );
}

function SlotRow(props: { row: Row; frame: Frame; xlen: number; format: NumberFormat; sp: bigint; showAddr: boolean }) {
  const { row, frame, xlen, format, sp, showAddr } = props;
  const ref = usePad(`mem:0x${row.addr.toString(16)}`);
  const glow = useGlow(row.changed, frame.step);
  const { reduced } = useAnim();
  const off = row.addr - sp;
  const offText = off === 0n ? 'sp' : off > 0n ? `sp+${off}` : `sp−${-off}`;

  return (
    <motion.li
      ref={ref}
      className={`slot${row.saved ? ' written' : ''}${row.changed ? ' changed' : ''}${row.value === 0n ? ' zero' : ''}${row.isSp ? ' is-sp' : ''}`}
      title={`Address 0x${toHex(row.addr, xlen)}`}
      initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
      animate={{ height: ROW_H, opacity: 1 }}
      exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="glow" ref={glow} />
      <span className="slot-gutter">
        {row.isSp && (
          <motion.span layoutId="sp-pill" className="pill sp" transition={SPRING}>
            sp
          </motion.span>
        )}
        {row.isFp && (
          <motion.span layoutId="fp-pill" className="pill fp" transition={SPRING}>
            s0
          </motion.span>
        )}
      </span>
      <span className="slot-desc">{describe(row)}</span>
      {showAddr && <span className="slot-addr">{toHex(row.addr, xlen).replace(/^0+(?=.{4})/, '')}</span>}
      <Odometer className="slot-value" text={row.value === null ? '?' : compactValue(row.value, xlen, format)} />
      <span className="slot-off">{offText}</span>
    </motion.li>
  );
}

function readPref(): Order {
  try {
    return localStorage.getItem('stackOrder') === 'memory' ? 'memory' : 'pile';
  } catch {
    return 'pile';
  }
}

export function StackView({ frame, xlen, format }: { frame: Frame | null; xlen: number; format: NumberFormat }) {
  const word = BigInt(xlen / 8);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showAddr, setShowAddr] = useState(false);
  const [order, setOrder] = useState<Order>(readPref);

  const model = useMemo(() => {
    if (!frame || frame.mem.length === 0) return null;
    const sp = frame.regs[2];
    const fp = frame.regs[8];
    const align = (a: bigint) => a - (a % word);
    const row = (addr: bigint, extra: Partial<Row> = {}): Row => ({
      addr,
      value: readWord(frame, addr, Number(word)),
      saved: frame.origins.get(addr),
      changed: frame.changedWords.has(addr),
      isSp: addr === align(sp),
      isFp: fp === addr && fp > sp,
      ...extra,
    });

    const blocks: Block[] = [];
    const top = align(frame.initialSp);
    blocks.push({ key: 'base', kind: 'base', title: 'Program start', sub: 'set up by the OS', rows: [row(top, { note: 'argc', saved: undefined })] });

    const counts = new Map<string, number>();
    frame.callFrames.forEach((f, i) => {
      const n = (counts.get(f.func) ?? 0) + 1;
      counts.set(f.func, n);
      const rows: Row[] = [];
      for (let a = align(f.high - word); a >= f.low; a -= word) rows.push(row(a));
      blocks.push({
        key: `f${f.id}`,
        kind: 'frame',
        title: `${f.func}()`,
        sub: n > 1 ? `call ${n}` : undefined,
        size: f.high - f.low,
        current: i === frame.callFrames.length - 1,
        rows,
      });
    });

    const free: Row[] = [];
    for (let i = 1; i <= FREE_ROWS; i++) free.push(row(align(sp) - BigInt(i) * word, { note: '', saved: undefined }));
    blocks.push({ key: 'free', kind: 'free', title: 'Free space', sub: 'the next push lands here', rows: free });

    return { blocks, sp, used: frame.initialSp - sp };
  }, [frame, word]);

  const shown = useMemo(() => {
    if (!model) return [];
    if (order === 'memory') return model.blocks;
    return [...model.blocks].reverse().map((b) => ({ ...b, rows: [...b.rows].reverse() }));
  }, [model, order]);

  // Keep the sp slot in view as the stack grows or shrinks.
  useEffect(() => {
    const t = setTimeout(() => {
      scrollRef.current?.querySelector('.is-sp')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 320);
    return () => clearTimeout(t);
  }, [model?.sp, order]);

  const enterFrom = order === 'pile' ? -1 : 1;

  const changeOrder = (o: Order) => {
    setOrder(o);
    try {
      localStorage.setItem('stackOrder', o);
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <section className="panel stack" aria-label="Stack">
      <header className="panel-head">
        <h2>Stack</h2>
        <span className="panel-note">{model ? `${model.used} bytes in use` : ''}</span>
        <div className="stack-tools">
          <div className="segmented" role="group" aria-label="Stack order">
            <button aria-pressed={order === 'pile'} onClick={() => changeOrder('pile')}>
              Newest on top
            </button>
            <button aria-pressed={order === 'memory'} onClick={() => changeOrder('memory')}>
              Memory order
            </button>
          </div>
          <button className="link-toggle" aria-pressed={showAddr} onClick={() => setShowAddr((s) => !s)}>
            {showAddr ? 'Hide addresses' : 'Addresses'}
          </button>
        </div>
      </header>

      <motion.div className="stack-scroll" ref={scrollRef} layoutScroll>
        {model ? (
          <div className={`pile ${order}${showAddr ? ' with-addr' : ''}`}>
            <AnimatePresence initial={false} mode="popLayout">
              {shown.map((b) => (
                <motion.div
                  key={b.key}
                  layout="position"
                  className={`block ${b.kind}${b.current ? ' current' : ''}`}
                  initial={{ opacity: 0, y: 28 * enterFrom, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 28 * enterFrom, scale: 0.97, transition: { duration: 0.25 } }}
                  transition={SPRING}
                >
                  <div className="block-head">
                    <span className="block-title">{b.title}</span>
                    {b.sub && <span className="block-sub">{b.sub}</span>}
                    {b.current && <span className="block-running">running</span>}
                    {b.size !== undefined && <span className="block-size">{b.size.toString()} bytes</span>}
                  </div>
                  <ol className="slots">
                    <AnimatePresence initial={false}>
                      {b.rows.map((r) => (
                        <SlotRow
                          key={r.addr.toString()}
                          row={r}
                          frame={frame!}
                          xlen={xlen}
                          format={format}
                          sp={model.sp}
                          showAddr={showAddr}
                        />
                      ))}
                    </AnimatePresence>
                  </ol>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        ) : (
          <p className="empty">Assemble a program to see its stack. Each function call adds a block to the pile, and returning removes it.</p>
        )}
      </motion.div>
    </section>
  );
}
