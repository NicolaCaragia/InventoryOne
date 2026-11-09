import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Icon } from './Icon';
import { useT } from '../i18n';

export const cn = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

// ---------- pulsanti ----------
type Variant = 'default' | 'primary' | 'danger' | 'ghost';
const VARIANT: Record<Variant, string> = {
  default: 'border-line bg-panel text-fg hover:bg-fg/5',
  primary: 'border-fg bg-fg text-bg hover:opacity-90',
  danger: 'border-bad/50 bg-panel text-bad hover:bg-bad/10',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-fg/5 hover:text-fg',
};
export function Button({ variant = 'default', small, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; small?: boolean }) {
  return (
    <button type="button" {...p}
      className={cn('inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition disabled:cursor-default disabled:opacity-50 select-none',
        small ? 'min-h-8 px-2.5 py-1 text-xs' : 'min-h-11 px-4 py-2 text-sm md:min-h-9 md:px-3.5', VARIANT[variant], className)} />
  );
}
/** Elimina in due passaggi: il primo tocco chiede conferma e dopo 4 secondi si annulla da solo. */
export function ConfirmButton({ label, confirmLabel, onConfirm, small, disabled }: { label: string; confirmLabel: string; onConfirm: () => void; small?: boolean; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const id = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(id); }, [armed]);
  return (
    <Button variant="danger" small={small} disabled={disabled} onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}
      className={armed ? 'bg-bad/15 font-semibold' : ''}>
      {armed ? confirmLabel : label}
    </Button>
  );
}

// ---------- contenitori ----------
export const Card = ({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLElement>) => (
  <section {...p} className={cn('rounded-xl border border-line bg-panel p-4', className)}>{children}</section>
);
export const H1 = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
    <h1 className="font-serif text-2xl font-normal md:text-3xl">{children}</h1>
    {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
  </div>
);
export const H2 = ({ children, right }: { children: ReactNode; right?: ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
    <h2 className="text-base font-medium">{children}</h2>
    {right && <div className="flex flex-wrap items-center gap-2 text-xs text-muted">{right}</div>}
  </div>
);
export const Muted = ({ children, className }: { children: ReactNode; className?: string }) => <p className={cn('text-xs text-muted', className)}>{children}</p>;
export const ErrorText = ({ children }: { children?: ReactNode }) => (children ? <p role="alert" className="text-sm text-bad">{children}</p> : null);
export const Spinner = () => {
  const t = useT();
  return <p className="p-6 text-center text-sm text-muted" role="status">{t('Caricamento…')}</p>;
};
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-muted">{children}</p>;
export const Badge = ({ children, tone = 'default', className }: { children: ReactNode; tone?: 'default' | 'ok' | 'warn' | 'bad' | 'muted'; className?: string }) => (
  <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs',
    tone === 'ok' && 'border-ok/60 text-ok', tone === 'warn' && 'border-warn/60 text-warn', tone === 'bad' && 'border-bad/60 text-bad',
    tone === 'muted' && 'border-line text-muted line-through', tone === 'default' && 'border-line text-fg', className)}>{children}</span>
);

// ---------- campi ----------
const FIELD = 'w-full min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-fg placeholder:text-muted/70 disabled:opacity-60 md:py-1.5';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cn(FIELD, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cn(FIELD, 'pr-8', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cn(FIELD, p.className)} />;
export function Field({ label, children, className, required }: { label: string; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cn('grid min-w-0 gap-1', className)}>
      <span className="text-xs text-muted">{label}{required && ' *'}</span>
      {children}
    </label>
  );
}

// ---------- finestre ----------
/** Finestra modale: sul telefono sale dal basso (come un foglio), su schermo largo sta al centro. */
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useT();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn('m-auto w-[min(560px,94vw)] max-h-[92dvh] overflow-hidden rounded-xl border border-line bg-panel p-0 text-fg shadow-2xl',
        'max-md:mb-0 max-md:mt-auto max-md:w-full max-md:max-w-none max-md:rounded-b-none', wide && 'md:w-[min(760px,94vw)]')}>
      {open && (
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 className="font-serif text-lg">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t('Chiudi')} className="grid size-9 place-items-center rounded-lg text-muted hover:bg-fg/5"><Icon name="x" /></button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** Segmenti/etichette di filtro (stato, vendor…): scorrono in orizzontale sul telefono. */
export function KpiButton({ label, value, active, onClick }: { label: string; value: number | string; active?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('min-w-28 flex-1 rounded-xl border bg-panel px-3 py-2 text-left transition hover:bg-fg/5', active ? 'border-fg' : 'border-line')}>
      <span className="block text-xs text-muted">{label}</span>
      <b className="font-serif text-2xl font-normal tabular-nums">{value}</b>
    </button>
  );
}
