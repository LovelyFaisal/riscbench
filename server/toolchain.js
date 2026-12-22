import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ISAS = {
  rv32i: { label: 'RV32I', march: 'rv32i', mabi: 'ilp32', xlen: 32 },
  rv32im: { label: 'RV32IM', march: 'rv32im', mabi: 'ilp32', xlen: 32 },
  rv32imac: { label: 'RV32IMAC', march: 'rv32imac', mabi: 'ilp32', xlen: 32 },
  rv32gc: { label: 'RV32GC', march: 'rv32gc', mabi: 'ilp32d', xlen: 32 },
  rv64i: { label: 'RV64I', march: 'rv64i', mabi: 'lp64', xlen: 64 },
  rv64im: { label: 'RV64IM', march: 'rv64im', mabi: 'lp64', xlen: 64 },
  rv64imac: { label: 'RV64IMAC', march: 'rv64imac', mabi: 'lp64', xlen: 64 },
  rv64gc: { label: 'RV64GC', march: 'rv64gc', mabi: 'lp64d', xlen: 64 },
};

for (const isa of Object.values(ISAS)) {
  isa.ldEmu = isa.xlen === 32 ? 'elf32lriscv' : 'elf64lriscv';
  isa.qemu = isa.xlen === 32 ? 'qemu-riscv32' : 'qemu-riscv64';
}

const AS = 'riscv64-unknown-elf-as';
const LD = 'riscv64-unknown-elf-ld';
const OBJDUMP = 'riscv64-unknown-elf-objdump';

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err?.code ?? 0, stdout, stderr });
    });
  });
}

// "prog.s:12: Error: illegal operands `addi x1,x2'" -> { line: 12, severity: 'error', message }
function parseDiagnostics(text) {
  const diags = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.endsWith('Assembler messages:')) continue;
    const m = /^prog\.s:(\d+): (Error|Warning|Fatal error): (.*)$/.exec(line);
    if (m) diags.push({ line: Number(m[1]), severity: m[2] === 'Warning' ? 'warning' : 'error', message: m[3] });
    else diags.push({ line: null, severity: /warning/i.test(line) ? 'warning' : 'error', message: line.replace(/^.*?ld: /, 'ld: ') });
  }
  return diags;
}

// Parse `objdump -d -l` output into per-instruction records tagged with their source line.
function parseObjdump(text) {
  const instructions = [];
  let line = null;
  let func = null;
  for (const raw of text.split('\n')) {
    const sym = /^[0-9a-f]+ <(.+)>:$/.exec(raw);
    if (sym) {
      func = sym[1];
      continue;
    }
    const src = /^\S.*\.s:(\d+)(?: \(discriminator \d+\))?$/.exec(raw);
    if (src) {
      line = Number(src[1]);
      continue;
    }
    const ins = /^\s+([0-9a-f]+):\s+([0-9a-f]+)\s+(.*)$/.exec(raw);
    if (ins) {
      instructions.push({
        pc: '0x' + ins[1],
        hex: ins[2],
        asm: ins[3].replace(/\s+/, ' ').replace(/\s*#.*$/, '').trim(),
        line,
        func,
      });
    }
  }
  return instructions;
}

export async function assemble(isaId, source) {
  const isa = ISAS[isaId];
  if (!isa) return { ok: false, diagnostics: [{ line: null, severity: 'error', message: `Unknown ISA ${isaId}` }] };

  const dir = await mkdtemp(path.join(tmpdir(), 'rvviz-'));
  await writeFile(path.join(dir, 'prog.s'), source.endsWith('\n') ? source : source + '\n');

  const as = await run(AS, [`-march=${isa.march}`, `-mabi=${isa.mabi}`, '-g', '-o', 'prog.o', 'prog.s'], dir);
  const diagnostics = parseDiagnostics(as.stderr);
  if (!as.ok) return { ok: false, diagnostics };

  const ld = await run(LD, ['-m', isa.ldEmu, '--no-relax', '-e', '_start', '-o', 'prog.elf', 'prog.o'], dir);
  diagnostics.push(...parseDiagnostics(ld.stderr));
  if (!ld.ok) return { ok: false, diagnostics };

  const dump = await run(OBJDUMP, ['-d', '-l', 'prog.elf'], dir);
  const instructions = parseObjdump(dump.stdout);

  return { ok: true, diagnostics, instructions, elf: path.join(dir, 'prog.elf'), dir, isa };
}
