import { useEffect, useRef, useState } from 'react';
import type { Diagnostic, Instr, Isa, RawSnap } from './model';

export type ServerMessage =
  | { type: 'hello'; isas: Isa[] }
  | { type: 'assembled'; ok: boolean; diagnostics: Diagnostic[]; instructions: Instr[]; xlen?: number }
  | { type: 'snapshot'; snap: RawSnap; reset?: boolean }
  | { type: 'output'; text: string }
  | { type: 'status'; running: boolean; message?: string | null }
  | { type: 'error'; message: string };

export type ClientMessage =
  | { type: 'assemble'; isa: string; source: string }
  | { type: 'step' }
  | { type: 'run'; speed: number; breakpoints: number[] }
  | { type: 'pause' }
  | { type: 'reset' }
  | { type: 'stop' };

export type ConnState = 'connecting' | 'open' | 'closed';

// WebSocket to the WSL backend, reconnecting every 1.5 s while it is unreachable.
export function useBackend(onMessage: (msg: ServerMessage) => void) {
  const [state, setState] = useState<ConnState>('connecting');
  const wsRef = useRef<WebSocket | null>(null);
  const handler = useRef(onMessage);
  handler.current = onMessage;

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
      wsRef.current = ws;
      setState('connecting');
      ws.onopen = () => setState('open');
      ws.onmessage = (e) => handler.current(JSON.parse(e.data));
      ws.onclose = () => {
        if (disposed) return;
        setState('closed');
        timer = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      wsRef.current?.close();
    };
  }, []);

  const send = (msg: ClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(msg));
  };
  return { state, send };
}
