// Sample programs. Each is generated for the selected XLEN so loads/stores and offsets match the word size.

export interface Example {
  id: string;
  name: string;
  source: (xlen: number) => string;
}

const ops = (xlen: number) => {
  const W = xlen / 8;
  return { W, S: xlen === 64 ? 'sd' : 'sw', L: xlen === 64 ? 'ld' : 'lw', SH: xlen === 64 ? 3 : 2 };
};

export const EXAMPLES: Example[] = [
  {
    id: 'call',
    name: 'Call with a stack frame',
    source: (xlen) => {
      const { W, S, L } = ops(xlen);
      return `# Call a function that saves ra and s0 in its stack frame.
# The result returns in a0 and becomes the exit code.
    .text
    .globl _start
_start:
    li   a0, 3
    li   a1, 4
    li   a2, 5
    call add3            # ra <- return address
    li   a7, 93          # exit(a0)
    ecall

add3:
    addi sp, sp, -16     # allocate the frame
    ${S}   ra, ${16 - W}(sp)
    ${S}   s0, ${16 - 2 * W}(sp)
    addi s0, sp, 16      # s0 = frame pointer
    add  a0, a0, a1
    add  a0, a0, a2
    ${L}   ra, ${16 - W}(sp)
    ${L}   s0, ${16 - 2 * W}(sp)
    addi sp, sp, 16      # free the frame
    ret
`;
    },
  },
  {
    id: 'recursion',
    name: 'Recursive sum',
    source: (xlen) => {
      const { W, S, L } = ops(xlen);
      return `# sum(n) = n + sum(n - 1), sum(0) = 0
# Every call pushes a new frame, so watch the stack grow and unwind.
    .text
    .globl _start
_start:
    li   a0, 4
    call sum
    li   a7, 93          # exit(sum(4)) = 10
    ecall

sum:
    addi sp, sp, -32
    ${S}   ra, ${32 - W}(sp)
    ${S}   s0, ${32 - 2 * W}(sp)
    addi s0, sp, 32
    ${S}   a0, ${32 - 3 * W}(sp)     # keep n for later
    beqz a0, sum_done
    addi a0, a0, -1
    call sum             # a0 = sum(n - 1)
    ${L}   t0, ${32 - 3 * W}(sp)     # t0 = n
    add  a0, a0, t0
sum_done:
    ${L}   ra, ${32 - W}(sp)
    ${L}   s0, ${32 - 2 * W}(sp)
    addi sp, sp, 32
    ret
`;
    },
  },
  {
    id: 'array',
    name: 'Local array and write()',
    source: (xlen) => {
      const { W, S, L, SH } = ops(xlen);
      return `# Fill an array that lives on the stack, sum it,
# print a message with the write syscall, then exit with the sum.
    .section .rodata
msg:
    .ascii "sum computed\\n"

    .text
    .globl _start
_start:
    addi sp, sp, -32     # room for 4 words
    li   t0, 10
    ${S}   t0, 0(sp)
    li   t0, 20
    ${S}   t0, ${W}(sp)
    li   t0, 30
    ${S}   t0, ${2 * W}(sp)
    li   t0, 40
    ${S}   t0, ${3 * W}(sp)

    li   a0, 0           # sum
    li   t1, 0           # i
    li   t2, 4
loop:
    slli t3, t1, ${SH}       # t3 = i * ${W}
    add  t3, sp, t3
    ${L}   t4, 0(t3)
    add  a0, a0, t4
    addi t1, t1, 1
    blt  t1, t2, loop

    mv   s1, a0          # keep the sum
    li   a0, 1           # write(1, msg, 13)
    la   a1, msg
    li   a2, 13
    li   a7, 64
    ecall

    addi sp, sp, 32
    mv   a0, s1
    li   a7, 93          # exit(100)
    ecall
`;
    },
  },
];

// If the editor still holds an unmodified example, return the same example for the new XLEN.
export function convertExample(source: string, fromXlen: number, toXlen: number): string | null {
  for (const ex of EXAMPLES) if (ex.source(fromXlen) === source) return ex.source(toXlen);
  return null;
}
