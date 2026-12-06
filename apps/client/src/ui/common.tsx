import { useEffect, useState, type ReactNode } from 'react';
import { serverNow, useGame } from '../store/game';
import { audio } from '../audio/AudioManager';

export function Modal({ title, onClose, children, actions, testId }: { title: string; onClose?: () => void; children: ReactNode; actions?: ReactNode; testId?: string }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal panel" role="dialog" aria-label={title} data-testid={testId}>
        <h2>{title}</h2>
        {children}
        {actions && <div className="actions">{actions}</div>}
      </div>
    </div>
  );
}

export function Seg<T extends string | number | boolean>({
  value,
  options,
  onChange,
  disabled,
  testId,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <div className="seg" data-testid={testId}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          className={o.value === value ? 'on' : ''}
          disabled={disabled}
          onClick={() => {
            audio.play('click');
            onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Remaining ms of the current phase, synced to the server clock. */
export function usePhaseRemaining(): { remaining: number; total: number } {
  const room = useGame((s) => s.room);
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 100);
    return () => clearInterval(t);
  }, []);
  if (!room?.phaseEndsAt) return { remaining: 0, total: 0 };
  return { remaining: Math.max(0, room.phaseEndsAt - serverNow()), total: room.phaseDuration };
}

export function useTick(ms = 100) {
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function Btn(props: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) {
  const { variant = '', size = '', className = '', onClick, onMouseEnter, ...rest } = props;
  return (
    <button
      {...rest}
      className={`btn ${variant} ${size} ${className}`}
      onMouseEnter={(e) => {
        if (!props.disabled) audio.play('hover');
        onMouseEnter?.(e);
      }}
      onClick={(e) => {
        audio.play('click');
        onClick?.(e);
      }}
    />
  );
}
