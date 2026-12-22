// Short reference for the editor's autocomplete and hover help: syntax, one-line meaning, and the
// extension that provides it ("pseudo" = assembler shorthand that expands to real instructions).

export interface InsnDoc {
  syntax: string;
  desc: string;
  ext: string;
}

const I = 'RV32I';
const I64 = 'RV64I';
const P = 'pseudo';

export const INSNS: Record<string, InsnDoc> = {
  // Arithmetic and logic
  add: { syntax: 'add rd, rs1, rs2', desc: 'rd = rs1 + rs2', ext: I },
  sub: { syntax: 'sub rd, rs1, rs2', desc: 'rd = rs1 − rs2', ext: I },
  addi: { syntax: 'addi rd, rs1, imm', desc: 'rd = rs1 + imm (12-bit signed, −2048..2047)', ext: I },
  and: { syntax: 'and rd, rs1, rs2', desc: 'rd = rs1 & rs2 (bitwise AND)', ext: I },
  or: { syntax: 'or rd, rs1, rs2', desc: 'rd = rs1 | rs2 (bitwise OR)', ext: I },
  xor: { syntax: 'xor rd, rs1, rs2', desc: 'rd = rs1 ^ rs2 (bitwise XOR)', ext: I },
  andi: { syntax: 'andi rd, rs1, imm', desc: 'rd = rs1 & imm', ext: I },
  ori: { syntax: 'ori rd, rs1, imm', desc: 'rd = rs1 | imm', ext: I },
  xori: { syntax: 'xori rd, rs1, imm', desc: 'rd = rs1 ^ imm', ext: I },
  sll: { syntax: 'sll rd, rs1, rs2', desc: 'rd = rs1 << rs2 (shift left logical)', ext: I },
  srl: { syntax: 'srl rd, rs1, rs2', desc: 'rd = rs1 >> rs2, filling with zeros', ext: I },
  sra: { syntax: 'sra rd, rs1, rs2', desc: 'rd = rs1 >> rs2, keeping the sign bit', ext: I },
  slli: { syntax: 'slli rd, rs1, shamt', desc: 'rd = rs1 << shamt', ext: I },
  srli: { syntax: 'srli rd, rs1, shamt', desc: 'rd = rs1 >> shamt, filling with zeros', ext: I },
  srai: { syntax: 'srai rd, rs1, shamt', desc: 'rd = rs1 >> shamt, keeping the sign bit', ext: I },
  slt: { syntax: 'slt rd, rs1, rs2', desc: 'rd = 1 if rs1 < rs2 (signed), else 0', ext: I },
  sltu: { syntax: 'sltu rd, rs1, rs2', desc: 'rd = 1 if rs1 < rs2 (unsigned), else 0', ext: I },
  slti: { syntax: 'slti rd, rs1, imm', desc: 'rd = 1 if rs1 < imm (signed), else 0', ext: I },
  sltiu: { syntax: 'sltiu rd, rs1, imm', desc: 'rd = 1 if rs1 < imm (unsigned), else 0', ext: I },
  lui: { syntax: 'lui rd, imm20', desc: 'rd = imm20 << 12 (load upper immediate)', ext: I },
  auipc: { syntax: 'auipc rd, imm20', desc: 'rd = pc + (imm20 << 12); used by call and la', ext: I },

  // RV64 word (32-bit) operations
  addw: { syntax: 'addw rd, rs1, rs2', desc: 'rd = sign-extend((rs1 + rs2)[31:0])', ext: I64 },
  subw: { syntax: 'subw rd, rs1, rs2', desc: 'rd = sign-extend((rs1 − rs2)[31:0])', ext: I64 },
  addiw: { syntax: 'addiw rd, rs1, imm', desc: 'rd = sign-extend((rs1 + imm)[31:0])', ext: I64 },
  sllw: { syntax: 'sllw rd, rs1, rs2', desc: '32-bit shift left, result sign-extended', ext: I64 },
  srlw: { syntax: 'srlw rd, rs1, rs2', desc: '32-bit logical shift right, result sign-extended', ext: I64 },
  sraw: { syntax: 'sraw rd, rs1, rs2', desc: '32-bit arithmetic shift right, result sign-extended', ext: I64 },
  slliw: { syntax: 'slliw rd, rs1, shamt', desc: '32-bit shift left by constant', ext: I64 },
  srliw: { syntax: 'srliw rd, rs1, shamt', desc: '32-bit logical shift right by constant', ext: I64 },
  sraiw: { syntax: 'sraiw rd, rs1, shamt', desc: '32-bit arithmetic shift right by constant', ext: I64 },

  // Loads and stores
  lb: { syntax: 'lb rd, off(rs1)', desc: 'Load 1 byte from memory, sign-extended', ext: I },
  lbu: { syntax: 'lbu rd, off(rs1)', desc: 'Load 1 byte from memory, zero-extended', ext: I },
  lh: { syntax: 'lh rd, off(rs1)', desc: 'Load 2 bytes, sign-extended', ext: I },
  lhu: { syntax: 'lhu rd, off(rs1)', desc: 'Load 2 bytes, zero-extended', ext: I },
  lw: { syntax: 'lw rd, off(rs1)', desc: 'Load 4 bytes (sign-extended on RV64)', ext: I },
  lwu: { syntax: 'lwu rd, off(rs1)', desc: 'Load 4 bytes, zero-extended', ext: I64 },
  ld: { syntax: 'ld rd, off(rs1)', desc: 'Load 8 bytes', ext: I64 },
  sb: { syntax: 'sb rs2, off(rs1)', desc: 'Store the low byte of rs2 at rs1 + off', ext: I },
  sh: { syntax: 'sh rs2, off(rs1)', desc: 'Store the low 2 bytes of rs2 at rs1 + off', ext: I },
  sw: { syntax: 'sw rs2, off(rs1)', desc: 'Store the low 4 bytes of rs2 at rs1 + off', ext: I },
  sd: { syntax: 'sd rs2, off(rs1)', desc: 'Store all 8 bytes of rs2 at rs1 + off', ext: I64 },

  // Branches and jumps
  beq: { syntax: 'beq rs1, rs2, label', desc: 'Branch if rs1 == rs2', ext: I },
  bne: { syntax: 'bne rs1, rs2, label', desc: 'Branch if rs1 != rs2', ext: I },
  blt: { syntax: 'blt rs1, rs2, label', desc: 'Branch if rs1 < rs2 (signed)', ext: I },
  bge: { syntax: 'bge rs1, rs2, label', desc: 'Branch if rs1 >= rs2 (signed)', ext: I },
  bltu: { syntax: 'bltu rs1, rs2, label', desc: 'Branch if rs1 < rs2 (unsigned)', ext: I },
  bgeu: { syntax: 'bgeu rs1, rs2, label', desc: 'Branch if rs1 >= rs2 (unsigned)', ext: I },
  jal: { syntax: 'jal rd, label', desc: 'rd = pc + 4, then jump to label (±1 MiB)', ext: I },
  jalr: { syntax: 'jalr rd, off(rs1)', desc: 'rd = pc + 4, then jump to rs1 + off', ext: I },

  // System
  ecall: { syntax: 'ecall', desc: 'System call: number in a7, arguments in a0–a5, result in a0 (93 = exit, 64 = write)', ext: I },
  ebreak: { syntax: 'ebreak', desc: 'Breakpoint trap for a debugger', ext: I },
  fence: { syntax: 'fence', desc: 'Order memory accesses between harts and devices', ext: I },
  'fence.i': { syntax: 'fence.i', desc: 'Synchronize instruction fetches with earlier stores', ext: 'Zifencei' },
  csrr: { syntax: 'csrr rd, csr', desc: 'Read a control and status register', ext: 'Zicsr' },
  csrw: { syntax: 'csrw csr, rs1', desc: 'Write a control and status register', ext: 'Zicsr' },
  csrrw: { syntax: 'csrrw rd, csr, rs1', desc: 'Swap: rd = csr, csr = rs1', ext: 'Zicsr' },
  csrrs: { syntax: 'csrrs rd, csr, rs1', desc: 'rd = csr, then set the bits of rs1 in csr', ext: 'Zicsr' },
  csrrc: { syntax: 'csrrc rd, csr, rs1', desc: 'rd = csr, then clear the bits of rs1 in csr', ext: 'Zicsr' },
  mret: { syntax: 'mret', desc: 'Return from a machine-mode trap to mepc', ext: 'privileged' },
  wfi: { syntax: 'wfi', desc: 'Wait for interrupt', ext: 'privileged' },

  // M extension
  mul: { syntax: 'mul rd, rs1, rs2', desc: 'rd = low bits of rs1 × rs2', ext: 'M' },
  mulh: { syntax: 'mulh rd, rs1, rs2', desc: 'rd = high bits of rs1 × rs2 (signed)', ext: 'M' },
  mulhu: { syntax: 'mulhu rd, rs1, rs2', desc: 'rd = high bits of rs1 × rs2 (unsigned)', ext: 'M' },
  div: { syntax: 'div rd, rs1, rs2', desc: 'rd = rs1 ÷ rs2 (signed)', ext: 'M' },
  divu: { syntax: 'divu rd, rs1, rs2', desc: 'rd = rs1 ÷ rs2 (unsigned)', ext: 'M' },
  rem: { syntax: 'rem rd, rs1, rs2', desc: 'rd = rs1 mod rs2 (signed)', ext: 'M' },
  remu: { syntax: 'remu rd, rs1, rs2', desc: 'rd = rs1 mod rs2 (unsigned)', ext: 'M' },
  mulw: { syntax: 'mulw rd, rs1, rs2', desc: '32-bit multiply, result sign-extended', ext: 'M (RV64)' },
  divw: { syntax: 'divw rd, rs1, rs2', desc: '32-bit signed divide', ext: 'M (RV64)' },
  remw: { syntax: 'remw rd, rs1, rs2', desc: '32-bit signed remainder', ext: 'M (RV64)' },

  // Pseudo-instructions
  li: { syntax: 'li rd, imm', desc: 'rd = imm (any size; expands to addi, or lui + addi, …)', ext: P },
  la: { syntax: 'la rd, label', desc: 'rd = address of label (auipc + addi)', ext: P },
  mv: { syntax: 'mv rd, rs', desc: 'rd = rs (addi rd, rs, 0)', ext: P },
  not: { syntax: 'not rd, rs', desc: 'rd = ~rs (xori rd, rs, -1)', ext: P },
  neg: { syntax: 'neg rd, rs', desc: 'rd = −rs (sub rd, zero, rs)', ext: P },
  nop: { syntax: 'nop', desc: 'Do nothing (addi zero, zero, 0)', ext: P },
  j: { syntax: 'j label', desc: 'Jump to label (jal zero, label)', ext: P },
  jr: { syntax: 'jr rs', desc: 'Jump to the address in rs (jalr zero, 0(rs))', ext: P },
  call: { syntax: 'call label', desc: 'Call a function: ra = return address, jump to label (auipc + jalr)', ext: P },
  tail: { syntax: 'tail label', desc: 'Jump to a function without saving a return address', ext: P },
  ret: { syntax: 'ret', desc: 'Return to the address in ra (jalr zero, 0(ra))', ext: P },
  beqz: { syntax: 'beqz rs, label', desc: 'Branch if rs == 0', ext: P },
  bnez: { syntax: 'bnez rs, label', desc: 'Branch if rs != 0', ext: P },
  bltz: { syntax: 'bltz rs, label', desc: 'Branch if rs < 0', ext: P },
  bgez: { syntax: 'bgez rs, label', desc: 'Branch if rs >= 0', ext: P },
  blez: { syntax: 'blez rs, label', desc: 'Branch if rs <= 0', ext: P },
  bgtz: { syntax: 'bgtz rs, label', desc: 'Branch if rs > 0', ext: P },
  bgt: { syntax: 'bgt rs1, rs2, label', desc: 'Branch if rs1 > rs2 (signed)', ext: P },
  ble: { syntax: 'ble rs1, rs2, label', desc: 'Branch if rs1 <= rs2 (signed)', ext: P },
  seqz: { syntax: 'seqz rd, rs', desc: 'rd = 1 if rs == 0, else 0', ext: P },
  snez: { syntax: 'snez rd, rs', desc: 'rd = 1 if rs != 0, else 0', ext: P },
};

// ABI name -> [x-number, role]
export const REGS: Record<string, [string, string]> = {
  zero: ['x0', 'Always 0; writes are ignored'],
  ra: ['x1', 'Return address, set by call'],
  sp: ['x2', 'Stack pointer'],
  gp: ['x3', 'Global pointer'],
  tp: ['x4', 'Thread pointer'],
  t0: ['x5', 'Temporary (caller-saved)'],
  t1: ['x6', 'Temporary (caller-saved)'],
  t2: ['x7', 'Temporary (caller-saved)'],
  s0: ['x8', 'Saved register / frame pointer (callee-saved)'],
  fp: ['x8', 'Frame pointer (same register as s0)'],
  s1: ['x9', 'Saved register (callee-saved)'],
  a0: ['x10', 'Argument 0 / return value'],
  a1: ['x11', 'Argument 1 / second return value'],
  ...Object.fromEntries([2, 3, 4, 5, 6].map((n) => [`a${n}`, [`x${10 + n}`, `Argument ${n}`]])),
  a7: ['x17', 'Argument 7 / system call number for ecall'],
  ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => [`s${n}`, [`x${16 + n}`, 'Saved register (callee-saved)']])),
  ...Object.fromEntries([3, 4, 5, 6].map((n) => [`t${n}`, [`x${25 + n}`, 'Temporary (caller-saved)']])),
};

export const DIRECTIVES: Record<string, string> = {
  '.text': 'Start the code section',
  '.data': 'Start the initialized data section',
  '.bss': 'Start the zero-initialized data section',
  '.section': 'Start a named section',
  '.globl': 'Make a symbol visible to the linker (e.g. _start)',
  '.global': 'Same as .globl',
  '.align': 'Align the next item to 2^n bytes',
  '.balign': 'Align the next item to n bytes',
  '.byte': 'Emit 1-byte values',
  '.half': 'Emit 2-byte values',
  '.word': 'Emit 4-byte values',
  '.dword': 'Emit 8-byte values',
  '.ascii': 'Emit a string without a terminating zero',
  '.asciz': 'Emit a zero-terminated string',
  '.string': 'Same as .asciz',
  '.space': 'Reserve n zero bytes',
  '.zero': 'Reserve n zero bytes',
  '.equ': 'Define a constant: .equ NAME, value',
  '.set': 'Same as .equ',
};
