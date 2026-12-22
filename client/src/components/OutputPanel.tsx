import { AnimatePresence, motion } from 'motion/react';
import type { Diagnostic, Finished, Instr } from '../model';

interface Props {
  next: Instr | null;
  executed: Instr | null;
  step: number | null;
  finished: Finished | null;
  viewingPast: boolean;
  diagnostics: Diagnostic[];
  output: string;
  notice: string | null;
  loaded: boolean;
}

function finishText(f: Finished) {
  return f.reason === 'exited' ? `Program exited with code ${f.exitCode}` : `Stopped by ${f.signal} (${f.meaning})`;
}

export function OutputPanel(p: Props) {
  const errors = p.diagnostics.filter((d) => d.severity === 'error');
  const warnings = p.diagnostics.filter((d) => d.severity === 'warning');

  return (
    <section className="console" aria-label="Execution status and program output">
      <div className="console-status">
        {p.loaded ? (
          <>
            <span className="step-count">Step {p.step ?? 0}</span>
            {p.finished ? (
              <span className={`finish ${p.finished.reason}`}>{finishText(p.finished)}</span>
            ) : p.next ? (
              <span className="next-ins">
                <span className="label">Next</span>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.code
                    key={p.next.pc}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18 }}
                  >
                    <span className="pc">{p.next.pc}</span>
                    <span className="hex">{p.next.hex}</span>
                    <span className="asm">{p.next.asm}</span>
                  </motion.code>
                </AnimatePresence>
              </span>
            ) : (
              <span className="next-ins">pc is outside the program text</span>
            )}
            {p.executed && !p.finished && (
              <span className="prev-ins">
                <span className="label">Ran</span>
                <code>{p.executed.asm}</code>
              </span>
            )}
            {p.viewingPast && <span className="past">Viewing history. Step forward to return to the live program.</span>}
          </>
        ) : errors.length ? (
          <span className="finish signal">Assembly failed with {errors.length === 1 ? '1 error' : `${errors.length} errors`}</span>
        ) : (
          <span className="idle">Write or pick a program, then assemble it. F10 steps, Shift+F10 steps back, F5 runs.</span>
        )}
      </div>

      {p.notice && <p className="notice">{p.notice}</p>}

      {(errors.length > 0 || warnings.length > 0) && (
        <ul className="diag-list">
          {[...errors, ...warnings].map((d, i) => (
            <li key={i} className={d.severity}>
              {d.line != null && <span className="diag-line">line {d.line}</span>}
              {d.message}
            </li>
          ))}
        </ul>
      )}

      <div className="stdout">
        <span className="label">Program output</span>
        <pre>{p.output || <span className="dim">Nothing written to stdout yet.</span>}</pre>
      </div>
    </section>
  );
}
