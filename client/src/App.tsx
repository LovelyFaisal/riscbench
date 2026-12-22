import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { MotionConfig, useReducedMotion } from 'motion/react';
import { useBackend, type ServerMessage } from './api';
import { buildFrame, type Diagnostic, type Frame, type Instr, type Isa, type RawSnap } from './model';
import { EXAMPLES, convertExample } from './examples';
import { Toolbar, SPEEDS } from './components/Toolbar';
import { RegisterView, type NumberFormat } from './components/RegisterView';
import { StackView } from './components/StackView';
import { Editor } from './components/Editor';
import { OutputPanel } from './components/OutputPanel';
import { TraceLayer } from './components/TraceLayer';
import { GdbView } from './components/GdbView';
import { AnimContext, PadContext } from './components/motionKit';

const MAX_HISTORY = 5000;

const FALLBACK_ISAS: Isa[] = [
  { id: 'rv32i', label: 'RV32I', xlen: 32 },
  { id: 'rv32im', label: 'RV32IM', xlen: 32 },
  { id: 'rv32imac', label: 'RV32IMAC', xlen: 32 },
  { id: 'rv32gc', label: 'RV32GC', xlen: 32 },
  { id: 'rv64i', label: 'RV64I', xlen: 64 },
  { id: 'rv64im', label: 'RV64IM', xlen: 64 },
  { id: 'rv64imac', label: 'RV64IMAC', xlen: 64 },
  { id: 'rv64gc', label: 'RV64GC', xlen: 64 },
];

interface Build {
  instructions: Instr[];
  byPc: Map<bigint, Instr>;
  xlen: number;
}

// Timeline of every snapshot received, so stepping back is instant and needs no re-execution.
interface Timeline {
  frames: Frame[];
  index: number;
  dir: 1 | -1;
}
type TimelineAction =
  | { type: 'snap'; raw: RawSnap; reset: boolean; build: Build }
  | { type: 'move'; by: 1 | -1 }
  | { type: 'latest' }
  | { type: 'clear' };

function timelineReducer(state: Timeline, action: TimelineAction): Timeline {
  switch (action.type) {
    case 'clear':
      return { frames: [], index: 0, dir: 1 };
    case 'snap': {
      const { raw, build } = action;
      if (action.reset) return { frames: [buildFrame(raw, null, build.byPc, build.xlen)], index: 0, dir: 1 };
      const prev = state.frames[state.frames.length - 1] ?? null;
      let frames = [...state.frames, buildFrame(raw, prev, build.byPc, build.xlen)];
      if (frames.length > MAX_HISTORY) frames = frames.slice(frames.length - MAX_HISTORY);
      return { frames, index: frames.length - 1, dir: 1 };
    }
    case 'latest':
      return { ...state, index: Math.max(state.frames.length - 1, 0), dir: 1 };
    case 'move': {
      const index = Math.min(Math.max(state.index + action.by, 0), state.frames.length - 1);
      return index === state.index ? state : { ...state, index, dir: action.by };
    }
  }
}

function readPref<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) || fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

export default function App() {
  const [isas, setIsas] = useState<Isa[]>(FALLBACK_ISAS);
  const [isaId, setIsaId] = useState<string>(() => readPref('isa', 'rv64gc'));
  const xlen = isas.find((i) => i.id === isaId)?.xlen ?? 64;
  // The editor's code is kept in the browser, so a reload doesn't lose your work.
  const [source, setSource] = useState(() => readPref('source', EXAMPLES[0].source(xlen)));
  useEffect(() => writePref('source', source), [source]);
  const [build, setBuild] = useState<Build | null>(null);
  const buildRef = useRef<Build | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [timeline, dispatch] = useReducer(timelineReducer, { frames: [], index: 0, dir: 1 });
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [speedIndex, setSpeedIndex] = useState(2);
  const [format, setFormat] = useState<NumberFormat>(() => readPref<NumberFormat>('format', 'hex'));
  const [theme, setTheme] = useState<'board' | 'fr4'>(() => readPref('theme', 'board'));
  const [layout, setLayout] = useState<'board' | 'gdb'>(() => readPref('layout', 'board'));
  const breakpointLines = useRef<number[]>([]);
  const registry = useMemo(() => new Map<string, HTMLElement>(), []);
  const reduced = useReducedMotion() ?? false;

  const onMessage = useCallback((msg: ServerMessage) => {
    switch (msg.type) {
      case 'hello':
        setIsas(msg.isas);
        break;
      case 'assembled': {
        setBusy(false);
        setDiagnostics(msg.diagnostics);
        setOutput('');
        setNotice(null);
        dispatch({ type: 'clear' });
        if (msg.ok && msg.xlen) {
          const b: Build = {
            instructions: msg.instructions,
            byPc: new Map(msg.instructions.map((i) => [BigInt(i.pc), i])),
            xlen: msg.xlen,
          };
          buildRef.current = b;
          setBuild(b);
        } else {
          buildRef.current = null;
          setBuild(null);
        }
        break;
      }
      case 'snapshot':
        if (!buildRef.current) return;
        if (msg.reset) {
          setOutput('');
          setNotice(null);
        }
        dispatch({ type: 'snap', raw: msg.snap, reset: !!msg.reset, build: buildRef.current });
        break;
      case 'output':
        setOutput((o) => o + msg.text);
        break;
      case 'status':
        setRunning(msg.running);
        if (msg.message) setNotice(msg.message);
        break;
      case 'error':
        setBusy(false);
        setNotice(msg.message);
        break;
    }
  }, []);

  const { state: conn, send } = useBackend(onMessage);

  const current = timeline.frames[timeline.index] ?? null;
  // When stepping back, highlight what the undone step changed, and play its traces in reverse.
  const frame = useMemo(() => {
    const undone = timeline.dir < 0 ? timeline.frames[timeline.index + 1] : null;
    if (!current || !undone) return current;
    return { ...current, changedRegs: undone.changedRegs, changedWords: undone.changedWords, traces: undone.traces };
  }, [current, timeline]);
  const latest = timeline.frames[timeline.frames.length - 1] ?? null;
  const atLatest = timeline.index === timeline.frames.length - 1;
  const loaded = build !== null;
  const nextInstr = frame && !frame.finished ? build?.byPc.get(frame.regs[32]) ?? null : null;
  const canStep = loaded && (!atLatest || !latest?.finished);
  const canBack = timeline.index > 0;

  const unload = useCallback(() => {
    send({ type: 'stop' });
    buildRef.current = null;
    setBuild(null);
    setRunning(false);
    dispatch({ type: 'clear' });
  }, [send]);

  const assembleNow = () => {
    if (conn !== 'open' || busy) return;
    setBusy(true);
    send({ type: 'assemble', isa: isaId, source });
  };

  const step = () => {
    if (!canStep || running) return;
    if (!atLatest) dispatch({ type: 'move', by: 1 });
    else send({ type: 'step' });
  };
  const back = () => {
    if (!running) dispatch({ type: 'move', by: -1 });
  };
  const runOrPause = () => {
    if (!loaded) return;
    if (running) return send({ type: 'pause' });
    if (latest?.finished) return;
    // Jump back to the live state, then let the backend drive.
    if (!atLatest) dispatch({ type: 'latest' });
    setNotice(null);
    send({ type: 'run', speed: SPEEDS[speedIndex], breakpoints: breakpointLines.current });
  };
  const restart = () => {
    if (loaded && !running) send({ type: 'reset' });
  };

  const changeIsa = (id: string) => {
    const nextXlen = isas.find((i) => i.id === id)?.xlen ?? xlen;
    const converted = convertExample(source, xlen, nextXlen);
    if (converted) setSource(converted);
    if (loaded) unload();
    setDiagnostics([]);
    setIsaId(id);
    writePref('isa', id);
  };

  // Keyboard: F10 step, Shift+F10 back, F5 run/pause, Ctrl+Enter assemble.
  const keys = useRef({ step, back, runOrPause, assembleNow });
  keys.current = { step, back, runOrPause, assembleNow };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F10') {
        e.preventDefault();
        if (e.shiftKey) keys.current.back();
        else keys.current.step();
      } else if (e.key === 'F5') {
        e.preventDefault();
        keys.current.runOrPause();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        keys.current.assembleNow();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'fr4' ? 'light' : 'dark';
    writePref('theme', theme);
  }, [theme]);

  const speed = SPEEDS[speedIndex];
  const anim = useMemo(
    () => ({ dir: timeline.dir, level: running && (speed === 0 || speed > 20) ? ('lite' as const) : ('full' as const), reduced }),
    [timeline.dir, running, speed, reduced],
  );

  const displayXlen = build?.xlen ?? xlen;

  const sourcePane = (
    <>
      <div className="source-head">
        <h2>Program</h2>
        <label className="field compact">
          <span>Example</span>
          <select
            value=""
            disabled={loaded}
            onChange={(e) => {
              const ex = EXAMPLES.find((x) => x.id === e.target.value);
              if (ex) {
                setSource(ex.source(xlen));
                setDiagnostics([]);
              }
            }}
          >
            <option value="" disabled>
              Load an example
            </option>
            {EXAMPLES.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name}
              </option>
            ))}
          </select>
        </label>
        {loaded && <span className="locked-note">Read-only while loaded. Choose Edit code to change it.</span>}
      </div>
      <Editor
        value={source}
        onChange={(v) => {
          setSource(v);
          if (diagnostics.length) setDiagnostics([]);
        }}
        readOnly={loaded}
        execLine={loaded ? nextInstr?.line ?? null : null}
        diagnostics={diagnostics}
        instructions={build?.instructions ?? []}
        onBreakpoints={(lines) => (breakpointLines.current = lines)}
      />
    </>
  );
  const outputPanel = (
    <OutputPanel
      next={nextInstr}
      executed={frame?.executed ?? null}
      step={frame?.step ?? null}
      finished={frame?.finished ?? null}
      viewingPast={!atLatest}
      diagnostics={diagnostics}
      output={output}
      notice={notice}
      loaded={loaded}
    />
  );

  return (
    <MotionConfig reducedMotion="user">
      <AnimContext.Provider value={anim}>
        <PadContext.Provider value={registry}>
          <div className="app">
            <Toolbar
              isas={isas}
              isaId={isaId}
              onIsa={changeIsa}
              conn={conn}
              loaded={loaded}
              busy={busy}
              running={running}
              canBack={canBack}
              canStep={canStep}
              speedIndex={speedIndex}
              onSpeed={setSpeedIndex}
              format={format}
              onFormat={(f) => {
                setFormat(f);
                writePref('format', f);
              }}
              theme={theme}
              onTheme={() => setTheme((t) => (t === 'board' ? 'fr4' : 'board'))}
              layout={layout}
              onLayout={() =>
                setLayout((l) => {
                  const next = l === 'board' ? 'gdb' : 'board';
                  writePref('layout', next);
                  return next;
                })
              }
              onAssemble={assembleNow}
              onEdit={unload}
              onReset={restart}
              onBack={back}
              onStep={step}
              onRun={runOrPause}
            />
            {conn === 'closed' && (
              <p className="offline">
                The WSL backend isn't reachable. From the project folder run <code>npm run dev</code>, which starts it inside WSL on port 3001.
              </p>
            )}
            {layout === 'gdb' ? (
              <main className="gdb-workbench">
                <GdbView
                  frame={frame}
                  xlen={displayXlen}
                  instructions={build?.instructions ?? []}
                  loaded={loaded}
                  source={sourcePane}
                />
                {outputPanel}
              </main>
            ) : (
              <main className="workbench">
                <div className="machine">
                  <RegisterView frame={frame} xlen={displayXlen} format={format} />
                  <StackView frame={frame} xlen={displayXlen} format={format} />
                </div>
                <div className="source">
                  {sourcePane}
                  {outputPanel}
                </div>
              </main>
            )}
            {layout === 'board' && <TraceLayer traces={frame?.traces ?? []} stamp={frame?.step ?? -1} />}
          </div>
        </PadContext.Provider>
      </AnimContext.Provider>
    </MotionConfig>
  );
}
