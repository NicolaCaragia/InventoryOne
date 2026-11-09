export const PALETTE = ['#4f7cff', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];
export const colorAt = (i: number) => PALETTE[i % PALETTE.length];

export interface Segment { label: string; value: number }

/** Grafico ad anello con il totale al centro. */
export function Donut({ segments, total, caption, size = 128 }: { segments: Segment[]; total: number; caption: string; size?: number }) {
  const r = 38, c = 2 * Math.PI * r;
  const sum = segments.reduce((n, s) => n + s.value, 0) || 1;
  let acc = 0;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={`${total} ${caption}`} className="shrink-0">
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-line)" strokeWidth="14" />
      {segments.map((s, i) => {
        const len = (s.value / sum) * c;
        const el = (
          <circle key={s.label} cx="50" cy="50" r={r} fill="none" stroke={colorAt(i)} strokeWidth="14"
            strokeDasharray={`${Math.max(len - (segments.length > 1 ? 0.8 : 0), 0)} ${c}`} strokeDashoffset={-acc} transform="rotate(-90 50 50)" />
        );
        acc += len;
        return el;
      })}
      <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="fill-fg font-serif" style={{ fontSize: 22 }}>{total}</text>
      <text x="50" y="65" textAnchor="middle" className="fill-muted" style={{ fontSize: 7 }}>{caption}</text>
    </svg>
  );
}
