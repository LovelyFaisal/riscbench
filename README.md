# Stackbench

**A visual RISC-V assembly debugger that runs your code on the real toolchain and a real emulator.**

Write RISC-V assembly, assemble it with GNU binutils, run it on QEMU, and step through it while
watching the registers and the stack change, all on one page.

![Stackbench board view: the editor with machine code beside each line, the register file, and the stack drawn as frames, stopped inside add3 with the saved return address and frame pointer visible](docs/screenshot-board.png)

<details>
<summary>gdb view: source on the left, register group and disassembly on the right</summary>

![Stackbench gdb view: the source editor on the left, and on the right the gdb-style register group above the disassembly with the current instruction highlighted](docs/screenshot-gdb.png)

</details>

## Why

I wanted to learn RISC-V assembly by *seeing* what my code does. The usual setup gets in the way:

- **gdb alone is slow to iterate with.** Every change means re-assembling, re-linking, starting
  QEMU in one terminal, attaching gdb in another, and re-running the same commands or scripts.
- **There is nothing to look at.** gdb prints numbers; it doesn't show the stack growing, a
  register being saved, or a value coming back.
- **Simulators aren't the real thing.** Educational simulators visualize well, but they use their
  own simplified CPU model, assembler, and system calls instead of a real toolchain and emulator.
  What you learn there doesn't always match what your Makefile and QEMU do.

## What Stackbench does

Stackbench combines both: the real tools underneath, a visual debugger on top.

- **Real toolchain.** Code is assembled and linked with `riscv64-unknown-elf-as` / `ld`, so the
  machine code you see (e.g. `450d` for `c.li a0, 3`) is exactly what GNU produces.
- **Real emulator.** Programs run on QEMU (`qemu-riscv32` / `qemu-riscv64`), driven by
  `gdb-multiarch` over the gdb machine interface.
- **One page, no terminals.** Edit, assemble and debug in the browser. Change the code and
  re-assemble with one click (or `Ctrl+Enter`).
- **Registers.** All 32 registers plus `pc`, with changed values highlighted, in hex or decimal.
- **Stack visualizer.** The stack drawn as frames per function, with `sp` and `fp` markers and
  each saved slot labeled with the register it came from.
- **gdb view.** A gdb TUI-style layout: your source on the left, the register group and
  disassembly on the right.
- **Stepping.** Step (`F10`), step back (`Shift+F10`, instant, no re-execution), run or pause
  (`F5`) at adjustable speed, and breakpoints in the editor gutter.
- **8 ISAs.** RV32I, RV32IM, RV32IMAC, RV32GC, RV64I, RV64IM, RV64IMAC, RV64GC.
- **Examples included.** A call with a stack frame, a recursive sum, and a local array printed
  with `write()`.

## How it works

```
Browser (Windows)                       WSL (Linux)
┌──────────────────────┐   WebSocket    ┌───────────────────────────────────────────┐
│ React + CodeMirror   │ ◄────────────► │ Node server (:3001)                       │
│ editor, registers,   │  via Vite proxy│  ├─ riscv64-unknown-elf-as / ld / objdump │
│ stack, gdb view      │  (:5173)       │  ├─ qemu-riscv32 / qemu-riscv64 -g <port> │
└──────────────────────┘                │  └─ gdb-multiarch (MI) → steps qemu       │
                                        └───────────────────────────────────────────┘
```

Programs run as Linux user-mode programs under QEMU, so `ecall` is a Linux system call
(`a7 = 93` exit, `a7 = 64` write).

## Requirements

- **Windows with WSL 2** (tested on Ubuntu 24.04), or plain Linux.
- **Node.js** on Windows (for the Vite dev server) and inside WSL (for the backend).
- Inside WSL, the RISC-V toolchain, QEMU user mode, and gdb:

```bash
sudo apt update
sudo apt install binutils-riscv64-unknown-elf qemu-user gdb-multiarch nodejs
```

## Getting started

From the project folder, in a Windows terminal:

```bash
npm run install:all   # installs root, server and client dependencies
npm run dev           # starts the backend in WSL (:3001) and the web app (:5173)
```

Open **http://localhost:5173**, pick an example or write your own, and click
**Assemble and load**.

For a single-server build: `npm start` builds the client and serves it from the backend on
**http://localhost:3001**.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Ctrl+Enter` | Assemble and load |
| `F10` | Step one instruction |
| `Shift+F10` | Step back |
| `F5` | Run / pause |

## Project layout

```
client/   React + Vite front end (editor, register view, stack view, gdb view)
server/   Node backend: assembles, runs QEMU, drives gdb, streams snapshots over WebSocket
```

## Security note

The backend runs whatever program it is sent, and QEMU user mode passes system calls through to
your WSL system (which can reach your Windows files under `/mnt/c`). Keep the backend on
`localhost` and don't expose port 3001 to a network.
