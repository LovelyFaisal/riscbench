// Editor help for learning: autocomplete for instructions, registers, directives and labels, and
// hover cards that explain the word under the mouse.
import { autocompletion, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import type { EditorState, Extension } from '@codemirror/state';
import { hoverTooltip } from '@codemirror/view';
import { DIRECTIVES, INSNS, REGS } from './riscvDocs';

const LABEL_DEF = /^\s*([A-Za-z_.$][\w.$]*):/gm;

function labelsIn(state: EditorState): string[] {
  const out = new Set<string>();
  for (const m of state.doc.toString().matchAll(LABEL_DEF)) out.add(m[1]);
  return [...out];
}

const insnOptions: Completion[] = Object.entries(INSNS).map(([label, d]) => ({
  label,
  type: d.ext === 'pseudo' ? 'function' : 'keyword',
  detail: d.syntax.slice(label.length).trim(),
  info: `${d.desc}  ·  ${d.ext}`,
}));
const directiveOptions: Completion[] = Object.entries(DIRECTIVES).map(([label, info]) => ({ label, type: 'namespace', info }));
const regOptions: Completion[] = Object.entries(REGS).map(([label, [x, role]]) => ({ label, type: 'variable', detail: x, info: role }));

function complete(ctx: CompletionContext): CompletionResult | null {
  const word = ctx.matchBefore(/[.\w$]*/);
  if (!word || (word.from === word.to && !ctx.explicit)) return null;
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, word.from - line.from);
  if (before.includes('#') || /"[^"]*$/.test(before)) return null; // inside a comment or string
  // The first word on a line (after an optional label) is the instruction or directive.
  const isOp = /^\s*([A-Za-z_.$][\w.$]*:\s*)?$/.test(before);
  const options = isOp
    ? word.text.startsWith('.')
      ? directiveOptions
      : insnOptions
    : [...regOptions, ...labelsIn(ctx.state).map((label) => ({ label, type: 'constant', detail: 'label' }))];
  return { from: word.from, options, validFor: /^[.\w$]*$/ };
}

function card(title: string, tag: string, body: string, syntax?: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'cm-doc';
  const head = el.appendChild(document.createElement('div'));
  head.className = 'cm-doc-head';
  const code = head.appendChild(document.createElement('code'));
  code.textContent = syntax ?? title;
  const badge = head.appendChild(document.createElement('span'));
  badge.className = 'cm-doc-tag';
  badge.textContent = tag;
  const p = el.appendChild(document.createElement('p'));
  p.textContent = body;
  return el;
}

const hover = hoverTooltip((view, pos) => {
  const line = view.state.doc.lineAt(pos);
  const text = line.text;
  let start = pos - line.from;
  let end = start;
  while (start > 0 && /[.\w$]/.test(text[start - 1])) start--;
  while (end < text.length && /[.\w$]/.test(text[end])) end++;
  if (start === end || text.slice(0, start).includes('#')) return null;
  const word = text.slice(start, end);
  const insn = INSNS[word];
  const reg = REGS[word];
  const dir = DIRECTIVES[word];
  if (!insn && !reg && !dir) return null;
  return {
    pos: line.from + start,
    end: line.from + end,
    above: true,
    create: () => ({
      dom: insn
        ? card(word, insn.ext, insn.desc, insn.syntax)
        : reg
          ? card(`${word}  (${reg[0]})`, 'register', reg[1])
          : card(word, 'directive', dir),
    }),
  };
});

export const assist: Extension = [autocompletion({ override: [complete], icons: false }), hover];
