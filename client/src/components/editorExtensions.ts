import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { RangeSet, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, WidgetType, gutter, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';
import type { Diagnostic, Instr } from '../model';

// --- Syntax highlighting

const REG = /^(x([12]?\d|3[01])|zero|ra|sp|gp|tp|fp|t[0-6]|s([0-9]|1[01])|a[0-7]|f([12]?\d|3[01])|ft([0-9]|1[01])|fs([0-9]|1[01])|fa[0-7])$/;

const riscvLanguage = StreamLanguage.define<{ sawOp: boolean }>({
  name: 'riscv',
  startState: () => ({ sawOp: false }),
  token(stream, state) {
    if (stream.sol()) state.sawOp = false;
    if (stream.eatSpace()) return null;
    if (stream.match(/^(#|\/\/).*/)) return 'comment';
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) return 'string';
    if (!state.sawOp && stream.match(/^[A-Za-z_.$][\w.$]*:/)) return 'labelName';
    if (stream.match(/^\.[A-Za-z_]\w*/)) {
      state.sawOp = true;
      return 'meta';
    }
    if (stream.match(/^-?(0x[0-9a-fA-F]+|\d+)\b/)) return 'number';
    if (stream.match(/^%?[A-Za-z_][\w.]*/)) {
      if (!state.sawOp) {
        state.sawOp = true;
        return 'keyword';
      }
      return REG.test(stream.current()) ? 'variableName' : 'labelName';
    }
    stream.next();
    return 'punctuation';
  },
  languageData: { commentTokens: { line: '#' } },
});

const highlight = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--syn-op)', fontWeight: '500' },
  { tag: t.variableName, color: 'var(--syn-reg)' },
  { tag: t.number, color: 'var(--syn-num)' },
  { tag: t.labelName, color: 'var(--syn-label)' },
  { tag: t.meta, color: 'var(--syn-dir)' },
  { tag: t.string, color: 'var(--syn-str)' },
  { tag: t.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: t.punctuation, color: 'var(--via)' },
]);

export const riscv: Extension = [riscvLanguage, syntaxHighlighting(highlight)];

// --- Current-instruction bar. One element that glides between lines instead of re-rendering per line.

export const setExecLine = StateEffect.define<number | null>();
const execLineField = StateField.define<number | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setExecLine)) v = e.value;
    return v;
  },
});

const execBarPlugin = ViewPlugin.fromClass(
  class {
    bar: HTMLDivElement;
    constructor(readonly view: EditorView) {
      this.bar = document.createElement('div');
      this.bar.className = 'cm-exec-bar';
      this.bar.setAttribute('aria-hidden', 'true');
      view.scrollDOM.prepend(this.bar);
      this.measure();
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.geometryChanged || u.heightChanged || u.startState.field(execLineField) !== u.state.field(execLineField)) {
        this.measure();
      }
    }
    measure() {
      this.view.requestMeasure({
        key: this,
        read: (v) => {
          const line = v.state.field(execLineField);
          if (line == null || line < 1 || line > v.state.doc.lines) return null;
          const block = v.lineBlockAt(v.state.doc.line(line).from);
          const scrollTop = v.scrollDOM.getBoundingClientRect().top;
          return { top: v.documentTop - scrollTop + v.scrollDOM.scrollTop + block.top, height: block.height };
        },
        write: (m) => {
          if (!m) {
            this.bar.classList.remove('on');
            return;
          }
          // First appearance should not slide in from the top of the file.
          if (!this.bar.classList.contains('on')) {
            this.bar.style.transition = 'none';
            this.bar.style.transform = `translateY(${m.top}px)`;
            void this.bar.offsetHeight;
            this.bar.style.transition = '';
          }
          this.bar.classList.add('on');
          this.bar.style.transform = `translateY(${m.top}px)`;
          this.bar.style.height = `${m.height}px`;
        },
      });
    }
    destroy() {
      this.bar.remove();
    }
  },
);

export const execLine: Extension = [execLineField, execBarPlugin];

// --- Assembler diagnostics shown inline at the end of the offending line.

export const setDiagnostics = StateEffect.define<Diagnostic[]>();

class DiagWidget extends WidgetType {
  constructor(readonly diag: Diagnostic) {
    super();
  }
  eq(other: DiagWidget) {
    return other.diag.message === this.diag.message && other.diag.severity === this.diag.severity;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = `cm-diag-msg ${this.diag.severity}`;
    el.textContent = this.diag.message;
    return el;
  }
}

const diagnosticsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setDiagnostics)) continue;
      const ranges = [];
      for (const d of e.value) {
        if (d.line == null || d.line < 1 || d.line > tr.state.doc.lines) continue;
        const line = tr.state.doc.line(d.line);
        ranges.push(Decoration.line({ class: `cm-diag-line ${d.severity}` }).range(line.from));
        ranges.push(Decoration.widget({ widget: new DiagWidget(d), side: 1 }).range(line.to));
      }
      deco = Decoration.set(ranges, true);
    }
    if (tr.docChanged) deco = Decoration.none; // stale once the code changes
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const diagnostics: Extension = diagnosticsField;

// --- Machine code gutter: the real encodings objdump reported for each source line.

export const setInstructions = StateEffect.define<Instr[]>();

const instructionsField = StateField.define<Map<number, Instr[]>>({
  create: () => new Map(),
  update(map, tr) {
    for (const e of tr.effects) {
      if (!e.is(setInstructions)) continue;
      map = new Map();
      for (const ins of e.value) {
        if (ins.line == null) continue;
        if (!map.has(ins.line)) map.set(ins.line, []);
        map.get(ins.line)!.push(ins);
      }
    }
    return map;
  },
});

class HexMarker extends GutterMarker {
  constructor(readonly ins: Instr[]) {
    super();
  }
  eq(other: HexMarker) {
    return other.ins.map((i) => i.hex).join() === this.ins.map((i) => i.hex).join();
  }
  toDOM() {
    const el = document.createElement('span');
    el.textContent = this.ins.map((i) => i.hex).join(' ');
    el.title = this.ins.map((i) => `${i.pc}  ${i.hex}  ${i.asm}`).join('\n');
    if (this.ins.length > 1) el.dataset.expanded = String(this.ins.length);
    return el;
  }
}

export const machineCode: Extension = [
  instructionsField,
  gutter({
    class: 'cm-hex-gutter',
    lineMarker(view, line) {
      const n = view.state.doc.lineAt(line.from).number;
      const ins = view.state.field(instructionsField).get(n);
      return ins ? new HexMarker(ins) : null;
    },
    lineMarkerChange: (u) => u.transactions.some((tr) => tr.effects.some((e) => e.is(setInstructions))),
  }),
];

// --- Breakpoints: click the gutter to toggle. Run pauses when it reaches one.

const breakpointEffect = StateEffect.define<{ pos: number; on: boolean }>({
  map: (val, mapping) => ({ pos: mapping.mapPos(val.pos), on: val.on }),
});

class BreakpointMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement('span');
    el.className = 'cm-bp-dot';
    return el;
  }
}
const bpMarker = new BreakpointMarker();

const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(breakpointEffect)) continue;
      if (e.value.on) set = set.update({ add: [bpMarker.range(e.value.pos)] });
      else set = set.update({ filter: (from) => from !== e.value.pos });
    }
    return set;
  },
});

function toggleBreakpoint(view: EditorView, pos: number) {
  let has = false;
  view.state.field(breakpointField).between(pos, pos, () => {
    has = true;
  });
  view.dispatch({ effects: breakpointEffect.of({ pos, on: !has }) });
}

export function breakpoints(onChange: (lines: number[]) => void): Extension {
  return [
    breakpointField,
    gutter({
      class: 'cm-bp-gutter',
      markers: (v) => v.state.field(breakpointField),
      initialSpacer: () => bpMarker,
      domEventHandlers: {
        mousedown(view, line) {
          toggleBreakpoint(view, line.from);
          return true;
        },
      },
    }),
    EditorView.updateListener.of((u) => {
      const touched = u.docChanged || u.transactions.some((tr) => tr.effects.some((e) => e.is(breakpointEffect)));
      if (!touched) return;
      const lines: number[] = [];
      const iter = u.state.field(breakpointField).iter();
      for (; iter.value; iter.next()) lines.push(u.state.doc.lineAt(iter.from).number);
      onChange(lines);
    }),
  ];
}

// --- Theme: colors come from CSS custom properties so the light/dark switch needs no reconfiguration.

export const boardTheme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'transparent', color: 'var(--silk)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: "'Martian Mono', ui-monospace, monospace", lineHeight: '1.75', position: 'relative' },
  '.cm-content': { position: 'relative', zIndex: '1', caretColor: 'var(--copper)', padding: '12px 0' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: 'var(--via)' },
  '.cm-cursor': { borderLeftColor: 'var(--copper)', borderLeftWidth: '2px' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { backgroundColor: 'var(--selection) !important' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 4px', fontSize: '11px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--silk)' },
  '&.cm-focused .cm-activeLine': { backgroundColor: 'var(--mask-line)' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '&.cm-focused .cm-matchingBracket': { backgroundColor: 'var(--copper-soft)', outline: '1px solid var(--copper)', borderRadius: '2px' },
  '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: 'var(--fault-soft)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--copper-soft)', borderRadius: '2px' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--syn-num) 25%, transparent)', borderRadius: '2px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--syn-num) 50%, transparent)' },

  // Find / replace panel (Ctrl+F, Ctrl+H)
  '.cm-panels': { backgroundColor: 'var(--mask)', color: 'var(--silk)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--pad-edge)' },
  '.cm-panel.cm-search': { padding: '8px 12px', fontFamily: "'Schibsted Grotesk', system-ui, sans-serif", fontSize: '12px' },
  '.cm-panel.cm-search label': { color: 'var(--via)', fontSize: '12px' },
  '.cm-panel.cm-search input[type=checkbox]': { accentColor: 'var(--copper)', verticalAlign: 'middle' },
  '.cm-panel.cm-search [name=close]': { color: 'var(--via)', right: '8px', top: '6px', fontSize: '16px' },
  '.cm-textfield': {
    backgroundColor: 'var(--mask-deep)',
    border: '1px solid var(--pad-edge)',
    borderRadius: '4px',
    color: 'var(--silk)',
    padding: '4px 8px',
    fontSize: '12px',
  },
  '.cm-textfield:focus': { outline: 'none', borderColor: 'var(--copper)' },
  '.cm-button': {
    backgroundImage: 'none',
    backgroundColor: 'transparent',
    border: '1px solid var(--pad-edge)',
    borderRadius: '4px',
    color: 'var(--silk)',
    padding: '3px 10px',
    fontSize: '12px',
  },
  '.cm-button:hover': { borderColor: 'var(--copper)' },

  // Tooltips: autocomplete and hover cards
  '.cm-tooltip': {
    backgroundColor: 'var(--mask)',
    border: '1px solid var(--pad-edge)',
    borderRadius: '6px',
    color: 'var(--silk)',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
    overflow: 'hidden',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontFamily: "'Martian Mono', ui-monospace, monospace", fontSize: '12px', maxHeight: '16em' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '3px 10px', lineHeight: '1.6' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--copper-soft)', color: 'var(--silk)' },
  '.cm-completionLabel': { color: 'var(--syn-op)' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--copper)', fontWeight: '600' },
  '.cm-completionDetail': { color: 'var(--via)', fontStyle: 'normal', marginLeft: '1em' },
  '.cm-tooltip.cm-completionInfo': {
    padding: '8px 10px',
    maxWidth: '320px',
    fontFamily: "'Schibsted Grotesk', system-ui, sans-serif",
    fontSize: '12px',
    color: 'var(--via)',
  },
  '.cm-doc': { padding: '8px 12px', maxWidth: '380px', fontFamily: "'Schibsted Grotesk', system-ui, sans-serif" },
  '.cm-doc-head': { display: 'flex', alignItems: 'baseline', gap: '10px' },
  '.cm-doc-head code': { fontFamily: "'Martian Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--syn-op)', fontWeight: '500' },
  '.cm-doc-tag': {
    marginLeft: 'auto',
    padding: '1px 7px',
    borderRadius: '10px',
    backgroundColor: 'var(--copper-soft)',
    color: 'var(--copper)',
    fontSize: '10.5px',
    whiteSpace: 'nowrap',
  },
  '.cm-doc p': { margin: '4px 0 0', fontSize: '12.5px', color: 'var(--via)', lineHeight: '1.45' },
});
