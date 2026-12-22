import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { EditorView, drawSelection, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view';
import type { Diagnostic, Instr } from '../model';
import {
  boardTheme,
  breakpoints,
  diagnostics as diagnosticsExt,
  execLine as execLineExt,
  machineCode,
  riscv,
  setDiagnostics,
  setExecLine,
  setInstructions,
} from './editorExtensions';

interface Props {
  value: string;
  onChange: (v: string) => void;
  readOnly: boolean;
  execLine: number | null;
  diagnostics: Diagnostic[];
  instructions: Instr[];
  onBreakpoints: (lines: number[]) => void;
}

export function Editor({ value, onChange, readOnly, execLine, diagnostics, instructions, onBreakpoints }: Props) {
  const [view, setView] = useState<EditorView | null>(null);
  const bpCallback = useRef(onBreakpoints);
  bpCallback.current = onBreakpoints;

  const extensions = useMemo(
    () => [
      lineNumbers(),
      breakpoints((lines) => bpCallback.current(lines)),
      machineCode,
      highlightSpecialChars(),
      history(),
      drawSelection(),
      keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
      riscv,
      execLineExt,
      diagnosticsExt,
      boardTheme,
    ],
    [],
  );

  useEffect(() => {
    if (!view) return;
    view.dispatch({ effects: setExecLine.of(execLine) });
    if (execLine != null && execLine <= view.state.doc.lines) {
      const pos = view.state.doc.line(execLine).from;
      view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'nearest', yMargin: 48 }) });
    }
  }, [view, execLine]);

  useEffect(() => {
    view?.dispatch({ effects: setDiagnostics.of(diagnostics) });
  }, [view, diagnostics]);

  // Breakpoint markers live in this editor's state, so they go away with it.
  useEffect(() => () => bpCallback.current([]), []);

  useEffect(() => {
    view?.dispatch({ effects: setInstructions.of(instructions) });
  }, [view, instructions]);

  return (
    <div className={`editor${readOnly ? ' locked' : ''}`}>
      <CodeMirror
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        editable={!readOnly}
        basicSetup={false}
        theme="none"
        extensions={extensions}
        onCreateEditor={(v) => setView(v)}
        height="100%"
        aria-label="RISC-V assembly source"
      />
    </div>
  );
}
