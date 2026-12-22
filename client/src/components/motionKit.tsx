import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { PadKey } from '../model';

// --- Pad registry: registers and stack slots register their DOM node so traces can connect them.

type Registry = Map<PadKey, HTMLElement>;
export const PadContext = createContext<Registry>(new Map());

export function usePad(key: PadKey) {
  const registry = useContext(PadContext);
  return useCallback(
    (el: HTMLElement | null) => {
      if (el) registry.set(key, el);
      else if (registry.get(key)) registry.delete(key);
    },
    [registry, key],
  );
}

// --- Animation settings shared by every animated element.
// dir: 1 when stepping forward, -1 when stepping back. level drops to 'lite' during fast runs.

export interface AnimSettings {
  dir: 1 | -1;
  level: 'full' | 'lite';
  reduced: boolean;
}
export const AnimContext = createContext<AnimSettings>({ dir: 1, level: 'full', reduced: false });
export const useAnim = () => useContext(AnimContext);

export const SPRING = { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 } as const;

// --- Odometer: each character rolls vertically when it changes, in the direction of the step.

const roll = {
  enter: (dir: number) => ({ y: dir > 0 ? '100%' : '-100%', opacity: 0 }),
  center: { y: '0%', opacity: 1 },
  exit: (dir: number) => ({ y: dir > 0 ? '-100%' : '100%', opacity: 0 }),
};

export function Odometer({ text, dimLeading = 0, className }: { text: string; dimLeading?: number; className?: string }) {
  const { dir, level, reduced } = useAnim();
  if (level === 'lite' || reduced) {
    return (
      <span className={className}>
        <span className="dim">{text.slice(0, dimLeading)}</span>
        {text.slice(dimLeading)}
      </span>
    );
  }
  const chars = text.split('');
  return (
    <span className={`odometer ${className ?? ''}`} aria-label={text}>
      {chars.map((ch, i) => (
        // Key columns from the right so changing lengths (decimal mode) keep digits aligned.
        <span key={chars.length - i} className={`odo-col${i < dimLeading ? ' dim' : ''}`} aria-hidden>
          <AnimatePresence initial={false} custom={dir}>
            <motion.span
              key={ch}
              className="odo-char"
              custom={dir}
              variants={roll}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            >
              {ch}
            </motion.span>
          </AnimatePresence>
          <span className="odo-sizer">{ch}</span>
        </span>
      ))}
      {/* Invisible plain-text copy on top, so selecting and copying gives the value in one piece. */}
      <span className="odo-copy" aria-hidden>
        {text}
      </span>
    </span>
  );
}

// --- Copper glow that fades out whenever `stamp` changes while `active` is true.

export function useGlow(active: boolean, stamp: unknown) {
  const ref = useRef<HTMLSpanElement>(null);
  const { reduced } = useAnim();
  useEffect(() => {
    if (!active || !ref.current) return;
    ref.current.getAnimations().forEach((a) => a.cancel());
    ref.current.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: reduced ? 250 : 750,
      easing: 'cubic-bezier(0.3, 0, 0.2, 1)',
    });
  }, [active, stamp, reduced]);
  return ref;
}
