import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { HelpCircle } from 'lucide-react';
import { Checkbox } from './ui/checkbox';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { cn } from '../lib/utils';

export const Hint = ({ children }: { children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger className="text-muted-foreground hover:text-foreground" aria-label="What is this?">
      <HelpCircle size={14} />
    </TooltipTrigger>
    <TooltipContent>{children}</TooltipContent>
  </Tooltip>
);

interface NumberFieldProps {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  /** Allow an empty field, reported as null. */
  optional?: boolean;
  placeholder?: string;
  hint?: ReactNode;
}

/** Number input that keeps whatever is being typed and reports only valid values. */
export function NumberField({ label, value, onChange, min = -Infinity, max = Infinity, step, integer, optional, placeholder, hint }: NumberFieldProps) {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  const parse = (t: string) => {
    if (t.trim() === '') return optional ? null : undefined;
    const v = Number(t.replace(',', '.'));
    return Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v)) ? v : undefined;
  };
  useEffect(() => {
    setText((t) => (parse(t) === value ? t : value === null ? '' : String(value)));
    // Only react to changes coming from outside, such as undo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const invalid = parse(text) === undefined;
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
        <label htmlFor={id}>{label}</label>
        {hint && <Hint>{hint}</Hint>}
      </div>
      <input
        id={id}
        className={cn('field', invalid && 'border-destructive')}
        type="number"
        inputMode="decimal"
        step={step ?? (integer ? 1 : 'any')}
        value={text}
        placeholder={placeholder}
        aria-invalid={invalid}
        onChange={(e) => {
          setText(e.target.value);
          const v = parse(e.target.value);
          if (v !== undefined && v !== value) onChange(v);
        }}
        onBlur={() => invalid && setText(value === null ? '' : String(value))}
      />
      {invalid && (
        <p className="mt-1 text-xs text-destructive">
          {Number.isFinite(min) && Number.isFinite(max) ? `Enter ${min} to ${max}` : Number.isFinite(min) ? `Enter ${min} or more` : 'Enter a number'}
        </p>
      )}
    </div>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: [T, string][]; onChange: (v: T) => void; hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1 text-xs text-muted-foreground">
        <label htmlFor={id}>{label}</label>
        {hint && <Hint>{hint}</Hint>}
      </div>
      <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>{t}</option>
        ))}
      </select>
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint, disabled }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode; disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <label className="flex cursor-pointer items-center gap-2">
        <Checkbox checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(!!v)} />
        {label}
      </label>
      {hint && <Hint>{hint}</Hint>}
    </div>
  );
}

export const Section = ({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) => (
  <section className="space-y-3 border-t pt-5">
    <div className="flex min-h-6 items-center justify-between gap-2">
      <h3 className="label !font-mono !tracking-wider">{title}</h3>
      {action}
    </div>
    {children}
  </section>
);

export const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div>
    <div className="font-mono text-xs font-medium text-muted-foreground">{label}</div>
    <div className="mt-1 font-display text-xl font-medium tracking-tight">{value}</div>
    {note && <div className="text-xs text-muted-foreground">{note}</div>}
  </div>
);

export const Notice = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' | 'error' }) => (
  <p role={tone === 'error' ? 'alert' : undefined} className={cn('border-l-2 py-0.5 pl-3 text-sm', tone === 'error' ? 'border-destructive text-destructive' : tone === 'warning' ? 'border-gold' : 'border-border text-muted-foreground')}>
    {children}
  </p>
);

export const Empty = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="py-10">
    <h2 className="text-xl">{title}</h2>
    <p className="mt-2 max-w-prose text-muted-foreground">{children}</p>
  </div>
);
