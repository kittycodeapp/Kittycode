import { Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { IconButton } from '../components/IconButton';
import { clearChannel, showChannel, useOutput } from '../state/output';

export function OutputActions() {
  const active = useOutput((state) => state.active);
  const names = useOutput((state) => Object.keys(state.channels).join('\n'));
  const channels = [...new Set([active, ...names.split('\n').filter(Boolean)])].sort();
  return (
    <>
      <select
        className="field compact"
        aria-label="Output channel"
        value={active}
        onChange={(e) => showChannel(e.target.value)}
      >
        {channels.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <IconButton icon={Trash2} label="Clear output" onClick={() => clearChannel(active)} />
    </>
  );
}

export function OutputView() {
  const lines = useOutput((state) => state.channels[state.active]);
  const ref = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    if (stick.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines]);
  return (
    <pre
      ref={ref}
      className="log selectable"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
      }}
    >
      {lines?.join('\n') || 'No output yet.'}
    </pre>
  );
}
