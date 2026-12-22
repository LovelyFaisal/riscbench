import { useContext, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Trace } from '../model';
import { PadContext, useAnim } from './motionKit';

interface Drawn {
  d: string;
  start: [number, number];
  end: [number, number];
}

const CHAMFER = 8;

type Pt = [number, number];

// Where a trace attaches to a pad, and the horizontal lane it uses to reach the left channel.
// Registers attach at their bottom edge and run along the gap between pad rows, so lines never
// cross register text. Stack slots attach at the left edge of their block.
function anchor(el: HTMLElement): { pin: Pt; lane: number; channel: number } {
  const r = el.getBoundingClientRect();
  const scroller = el.closest('.stack-scroll');
  if (scroller) {
    const s = scroller.getBoundingClientRect();
    const y = Math.min(Math.max(r.top + r.height / 2, s.top + 6), s.bottom - 6);
    return { pin: [r.left, y], lane: y, channel: r.left - 9 };
  }
  const grid = el.closest('.reg-grid')?.getBoundingClientRect() ?? r;
  const lane = r.bottom + 2.5;
  return { pin: [r.left + 14, lane], lane, channel: grid.left - 9 };
}

// Polyline with 45° chamfered corners, PCB style.
function chamfered(points: Pt[]): string {
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    const lenIn = Math.hypot(x - px, y - py);
    const lenOut = Math.hypot(nx - x, ny - y);
    const c = Math.min(CHAMFER, lenIn / 2, lenOut / 2);
    if (c < 1) {
      d += ` L${x},${y}`;
      continue;
    }
    d += ` L${x - ((x - px) / lenIn) * c},${y - ((y - py) / lenIn) * c}`;
    d += ` L${x + ((nx - x) / lenOut) * c},${y + ((ny - y) / lenOut) * c}`;
  }
  const last = points[points.length - 1];
  return d + ` L${last[0]},${last[1]}`;
}

function route(a: HTMLElement, b: HTMLElement): Drawn {
  const A = anchor(a);
  const B = anchor(b);
  const cx = Math.min(A.channel, B.channel);
  const points: Pt[] = [A.pin, [cx, A.lane], [cx, B.lane], B.pin];
  return { d: chamfered(points), start: A.pin, end: B.pin };
}

export function TraceLayer({ traces, stamp }: { traces: Trace[]; stamp: number }) {
  const registry = useContext(PadContext);
  const { dir, level, reduced } = useAnim();
  const [drawn, setDrawn] = useState<{ key: string; paths: Drawn[] } | null>(null);

  useEffect(() => {
    if (level === 'lite' || reduced || traces.length === 0) {
      setDrawn(null);
      return;
    }
    // Wait for new stack slots to finish expanding before measuring.
    const t = setTimeout(() => {
      const paths: Drawn[] = [];
      for (const tr of traces) {
        const a = registry.get(dir > 0 ? tr.from : tr.to);
        const b = registry.get(dir > 0 ? tr.to : tr.from);
        if (!a || !b) continue;
        paths.push(route(a, b));
      }
      setDrawn({ key: `${stamp}:${dir}`, paths });
    }, 140);
    const clear = setTimeout(() => setDrawn(null), 1500);
    return () => {
      clearTimeout(t);
      clearTimeout(clear);
    };
  }, [traces, stamp, dir, level, reduced, registry]);

  return (
    <svg className="trace-layer" aria-hidden>
      <AnimatePresence>
        {drawn && (
          <motion.g key={drawn.key} initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }}>
            {drawn.paths.map((p, i) => (
              <g key={i}>
                <motion.path
                  d={p.d}
                  className="trace-glow"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.5, ease: [0.65, 0, 0.35, 1] }}
                />
                <motion.path
                  d={p.d}
                  className="trace"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.5, ease: [0.65, 0, 0.35, 1] }}
                />
                <motion.circle className="via" cx={p.start[0]} cy={p.start[1]} r={3.5} initial={{ scale: 0 }} animate={{ scale: 1 }} />
                <motion.circle
                  className="via"
                  cx={p.end[0]}
                  cy={p.end[1]}
                  r={3.5}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: 0.45, type: 'spring', stiffness: 500, damping: 20 }}
                />
              </g>
            ))}
          </motion.g>
        )}
      </AnimatePresence>
    </svg>
  );
}
