import type { ReactNode } from 'react';
import type { Isa } from '../model';
import type { ConnState } from '../api';
import type { NumberFormat } from './RegisterView';

export const SPEEDS = [1, 2, 4, 8, 15, 30, 60, 0]; // steps per second, 0 = as fast as possible

interface Props {
  isas: Isa[];
  isaId: string;
  onIsa: (id: string) => void;
  conn: ConnState;
  loaded: boolean;
  busy: boolean;
  running: boolean;
  canBack: boolean;
  canStep: boolean;
  speedIndex: number;
  onSpeed: (i: number) => void;
  format: NumberFormat;
  onFormat: (f: NumberFormat) => void;
  theme: 'board' | 'fr4';
  onTheme: () => void;
  layout: 'board' | 'gdb';
  onLayout: () => void;
  onAssemble: () => void;
  onEdit: () => void;
  onReset: () => void;
  onBack: () => void;
  onStep: () => void;
  onRun: () => void;
}

const Icon = {
  back: <path d="M10 3 4 8l6 5M13 3v10" />,
  step: <path d="M6 3l6 5-6 5M3 3v10" />,
  run: <path d="M4 3l9 5-9 5z" />,
  pause: <path d="M5 3v10M11 3v10" />,
  reset: <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3 2.5v3h3" />,
};

function Glyph({ d }: { d: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {d}
    </svg>
  );
}

export function Toolbar(p: Props) {
  const speed = SPEEDS[p.speedIndex];
  return (
    <header className="toolbar">
      <div className="brand">
        <svg viewBox="0 0 28 28" width="26" height="26" aria-hidden className="brand-chip">
          <rect x="6" y="6" width="16" height="16" rx="2" />
          {[9, 14, 19].map((v) => (
            <g key={v}>
              <line x1={v} y1="1.5" x2={v} y2="6" />
              <line x1={v} y1="22" x2={v} y2="26.5" />
              <line x1="1.5" y1={v} x2="6" y2={v} />
              <line x1="22" y1={v} x2="26.5" y2={v} />
            </g>
          ))}
        </svg>
        <span className="brand-name">Stackbench</span>
      </div>

      <label className="field">
        <span>ISA</span>
        <select value={p.isaId} onChange={(e) => p.onIsa(e.target.value)} disabled={p.running}>
          {p.isas.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
      </label>

      {p.loaded ? (
        <button className="btn ghost" onClick={p.onEdit} disabled={p.running}>
          Edit code
        </button>
      ) : (
        <button className="btn primary" onClick={p.onAssemble} disabled={p.busy || p.conn !== 'open'} title="Ctrl+Enter">
          {p.busy ? 'Assembling…' : 'Assemble and load'}
        </button>
      )}

      <div className="transport" role="group" aria-label="Execution">
        <button className="btn icon" onClick={p.onReset} disabled={!p.loaded || p.running} title="Restart the program">
          <Glyph d={Icon.reset} />
          <span>Restart</span>
        </button>
        <button className="btn icon" onClick={p.onBack} disabled={!p.canBack || p.running} title="Step back (Shift+F10)">
          <Glyph d={Icon.back} />
          <span>Back</span>
        </button>
        <button className="btn icon step" onClick={p.onStep} disabled={!p.canStep || p.running} title="Step one instruction (F10)">
          <Glyph d={Icon.step} />
          <span>Step</span>
        </button>
        <button className={`btn icon${p.running ? ' active' : ''}`} onClick={p.onRun} disabled={!p.loaded || (!p.canStep && !p.running)} title="Run or pause (F5)">
          <Glyph d={p.running ? Icon.pause : Icon.run} />
          <span>{p.running ? 'Pause' : 'Run'}</span>
        </button>
      </div>

      <label className="field speed">
        <span>Speed</span>
        <input type="range" min={0} max={SPEEDS.length - 1} value={p.speedIndex} onChange={(e) => p.onSpeed(Number(e.target.value))} />
        <output>{speed === 0 ? 'Max' : `${speed}/s`}</output>
      </label>

      <div className="toolbar-end">
        <div className="segmented" role="group" aria-label="Number format">
          <button aria-pressed={p.format === 'hex'} onClick={() => p.onFormat('hex')}>Hex</button>
          <button aria-pressed={p.format === 'dec'} onClick={() => p.onFormat('dec')}>Dec</button>
        </div>
        <button className="btn ghost small" onClick={p.onLayout} aria-pressed={p.layout === 'gdb'} title="Toggle a plain gdb TUI layout (registers + disassembly)">
          {p.layout === 'gdb' ? 'Board view' : 'gdb view'}
        </button>
        <button className="btn ghost small" onClick={p.onTheme} title="Switch between dark and light mode">
          {p.theme === 'board' ? 'Light mode' : 'Dark mode'}
        </button>
        <span className={`conn ${p.conn}`} title={p.conn === 'open' ? 'Connected to the WSL toolchain' : 'Backend not connected'}>
          <i />
          {p.conn === 'open' ? 'WSL' : p.conn === 'connecting' ? 'Connecting' : 'Offline'}
        </span>
      </div>
    </header>
  );
}
