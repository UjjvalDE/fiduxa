'use client';

// Compact "before → after" view of a rewards audit entry + its reason.
import { useMessages } from '@/lib/i18n/client';

import rewardsMessages from '../_messages';

const TEXT_KEYS = ['reason', 'note', 'text'];
const NOISE_KEYS = ['_id', '__v', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'filters'];

const short = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'string') return v.length > 60 ? `${v.slice(0, 57)}…` : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    const s = JSON.stringify(v);
    return s.length > 60 ? `${s.slice(0, 57)}…` : s;
  } catch {
    return String(v);
  }
};

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function auditReason(after: unknown): string {
  const a = asRecord(after);
  for (const k of TEXT_KEYS) if (typeof a[k] === 'string' && a[k]) return a[k] as string;
  return '';
}

export function AuditChange({ before, after }: { before: unknown; after: unknown }) {
  const t = useMessages(rewardsMessages);
  const b = asRecord(before);
  const a = asRecord(after);
  const same = (k: string) => k in b && k in a && JSON.stringify(b[k]) === JSON.stringify(a[k]);
  // "before" can be a whole document snapshot (campaign edits) – then only show fields that were sent
  const snapshot = Object.keys(b).length > 8 && Object.keys(a).length > 0;
  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)])).filter((k) => !TEXT_KEYS.includes(k) && !NOISE_KEYS.includes(k) && !same(k) && !(snapshot && !(k in a)));
  if (keys.length === 0) return <span className="text-muted-grey">–</span>;
  const visible = keys.slice(0, 4);
  return (
    <div className="space-y-0.5">
      <ul className="space-y-0.5 text-xs">
        {visible.map((k) => (
          <li key={k} className="break-words">
            <span className="font-mono text-[11px] text-muted-grey">{k}</span>{' '}
            {k in b && <span className="text-charcoal">{short(b[k])}</span>}
            {k in b && k in a && <span className="text-muted-grey"> → </span>}
            {k in a && <span className="font-semibold text-pine-dark">{short(a[k])}</span>}
          </li>
        ))}
      </ul>
      {keys.length > visible.length && (
        <details className="text-xs">
          <summary className="cursor-pointer text-pine hover:underline">{t.audit.showMore}</summary>
          <pre className="mt-1 max-h-60 max-w-md overflow-auto whitespace-pre-wrap break-all rounded bg-cream p-2 font-mono text-charcoal">
            {JSON.stringify({ [t.common.before]: before, [t.common.after]: after }, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
