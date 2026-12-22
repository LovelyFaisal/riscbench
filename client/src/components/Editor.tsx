import { useEffect, useMemo, useRef, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentUnit } from '@codemirror/language';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { assist } from './editorAssist';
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

interface Cursor {
  line: number;
  col: number;
  selected: number;
  cursors: number;
}

function cursorOf(state: EditorState): Cursor {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  const selected = state.selection.ranges.reduce((n, r) => n + (r.to - r.from), 0);
  return { line: line.number, col: main.head - line.from + 1, selected, cursors: state.selection.ranges.length };
}

export function Editor({ value, onChange, readOnly, execLine, diagnostics, instructions, onBreakpoints }: Props) {
  const [view, setView] = useState<EditorView | null>(null);
  const [cursor, setCursor] = useState<Cursor>({ line: 1, col: 1, selected: 0, cursors: 1 });
  const bpCallback = useRef(onBreakpoints);
  bpCallback.current = onBreakpoints;

  const extensions = useMemo(
    () => [
      lineNumbers(),
      highlightActiveLineGutter(),
      breakpoints((lines) => bpCallback.current(lines)),
      machineCode,
      highlightSpecialChars(),
      history(),
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      indentUnit.of('    '),
      bracketMatching(),
      closeBrackets(),
      rectangularSelection(),
      crosshairCursor(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      search({ top: true }),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
      assist,
      EditorView.updateListener.of((u) => {
        if (u.selectionSet || u.docChanged) setCursor(cursorOf(u.state));
      }),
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
      <div className="editor-body">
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
      <div className="statusbar" aria-live="off">
        <span>
          Ln {cursor.line}, Col {cursor.col}
        </span>
        {cursor.selected > 0 && <span>{cursor.selected} selected</span>}
        {cursor.cursors > 1 && <span>{cursor.cursors} cursors</span>}
        <span className="statusbar-end">{readOnly ? 'Read-only' : 'Ctrl+Space suggestions · Ctrl+F find'}</span>
        <span>Spaces: 4</span>
        <span>RISC-V Assembly</span>
      </div>
    </div>
  );
}
