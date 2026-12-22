import { ABI, toHex, toSigned, type Frame } from '../model';
import { Odometer, useGlow, usePad } from './motionKit';

export type NumberFormat = 'hex' | 'dec';

function formatValue(v: bigint, xlen: number, format: NumberFormat) {
  if (format === 'dec') return toSigned(v, xlen).toString();
  return '0x' + v.toString(16);
}

function RegisterPad(props: {
  padKey: string;
  name: string;
  alias: string;
  value: bigint;
  xlen: number;
  format: NumberFormat;
  changed: boolean;
  stamp: number;
  emphasis?: 'sp' | 'fp';
}) {
  const ref = usePad(props.padKey);
  const glow = useGlow(props.changed, props.stamp);
  const text = formatValue(props.value, props.xlen, props.format);
  return (
    <div
      ref={ref}
      className={`pad reg${props.changed ? ' changed' : ''}${props.value === 0n ? ' zero' : ''}${props.emphasis ? ` em-${props.emphasis}` : ''}`}
      title={`${props.name} (${props.alias}) = 0x${toHex(props.value, props.xlen)} = ${toSigned(props.value, props.xlen)}`}
    >
      <span className="glow" ref={glow} />
      <span className="reg-name">
        <b>{props.name}</b>
        <span>{props.alias}</span>
      </span>
      <Odometer className="reg-value" text={text} />
    </div>
  );
}

export function RegisterView({ frame, xlen, format }: { frame: Frame | null; xlen: number; format: NumberFormat }) {
  const regs = frame?.regs ?? new Array(33).fill(0n);
  const stamp = frame?.step ?? -1;
  return (
    <section className={`panel registers xlen-${xlen}`} aria-label="Registers">
      <header className="panel-head">
        <h2>Registers</h2>
        <span className="panel-note">{xlen}-bit, {format === 'hex' ? 'hex' : 'signed decimal'}</span>
      </header>
      <div className="reg-grid">
        <RegisterPad
          padKey="pc"
          name="pc"
          alias="next"
          value={regs[32]}
          xlen={xlen}
          format="hex"
          changed={false}
          stamp={stamp}
        />
        {ABI.map((abi, i) => (
          <RegisterPad
            key={i}
            padKey={`reg:${i}`}
            name={abi}
            alias={`x${i}`}
            value={regs[i]}
            xlen={xlen}
            format={format}
            changed={frame?.changedRegs.has(i) ?? false}
            stamp={stamp}
            emphasis={i === 2 ? 'sp' : i === 8 ? 'fp' : undefined}
          />
        ))}
      </div>
    </section>
  );
}
