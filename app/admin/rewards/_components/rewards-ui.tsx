'use client';

// Shared building blocks for the admin rewards pages: status pills (always
// text + icon), point formatting, date range presets, CSV export, stat cards
// and a rewards-aware error translator.
import { useCallback, useId, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock,
  Download,
  Flag,
  Hourglass,
  Loader2,
  Pause,
  PencilLine,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { ApiError, downloadFile } from '@/lib/api';
import { TONE_CLASSES } from '@/lib/format';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import { NativeSelect } from '../../_components/states';
import { berlinToday, useErrorText } from '../../_components/use-api';
import rewardsMessages from '../_messages';
import type { AccountStatus, CampaignStatus, FlagStatus, HoldReason, ReferralStatus, ReviewStatus, RewardTxStatus } from '../_types';

type Tone = keyof typeof TONE_CLASSES;

// ---------------------------------------------------------------------------
// Pills
// ---------------------------------------------------------------------------

export function Pill({ tone, icon: Icon, children, className }: { tone: Tone; icon: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold',
        TONE_CLASSES[tone],
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  );
}

export function AccountStatusPill({ status }: { status: AccountStatus }) {
  const t = useMessages(rewardsMessages);
  return status === 'suspended' ? (
    <Pill tone="danger" icon={Ban}>
      {t.accountStatus.suspended}
    </Pill>
  ) : (
    <Pill tone="success" icon={CheckCircle2}>
      {t.accountStatus.active}
    </Pill>
  );
}

const TX_STATUS: Record<RewardTxStatus, { tone: Tone; icon: LucideIcon }> = {
  pending: { tone: 'warning', icon: Hourglass },
  available: { tone: 'success', icon: CheckCircle2 },
  posted: { tone: 'neutral', icon: CircleDot },
  void: { tone: 'neutral', icon: XCircle },
};

export function TxStatusPill({ status, holdReason }: { status: RewardTxStatus; holdReason?: HoldReason }) {
  const t = useMessages(rewardsMessages);
  const s = TX_STATUS[status] ?? TX_STATUS.posted;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <Pill tone={s.tone} icon={s.icon}>
        {t.txStatus[status] ?? status}
      </Pill>
      {status === 'pending' && holdReason && <span className="text-[11px] leading-tight text-muted-grey">{t.hold[holdReason] ?? holdReason}</span>}
    </span>
  );
}

const REF_STATUS: Record<ReferralStatus, { tone: Tone; icon: LucideIcon }> = {
  registered: { tone: 'neutral', icon: CircleDashed },
  verified: { tone: 'info', icon: CircleDot },
  booked: { tone: 'info', icon: Clock },
  completed: { tone: 'info', icon: CheckCircle2 },
  rewarded: { tone: 'success', icon: CheckCircle2 },
  rejected: { tone: 'danger', icon: XCircle },
};

export function ReferralStatusPill({ status }: { status: ReferralStatus }) {
  const t = useMessages(rewardsMessages);
  const s = REF_STATUS[status] ?? REF_STATUS.registered;
  return (
    <Pill tone={s.tone} icon={s.icon}>
      {t.referralStatus[status] ?? status}
    </Pill>
  );
}

export function ReviewPill({ status }: { status?: ReviewStatus }) {
  const t = useMessages(rewardsMessages);
  const st = status ?? 'none';
  if (st === 'none') return <span className="text-xs text-muted-grey">{t.reviewStatus.none}</span>;
  const map: Record<Exclude<ReviewStatus, 'none'>, { tone: Tone; icon: LucideIcon }> = {
    open: { tone: 'warning', icon: ShieldAlert },
    cleared: { tone: 'success', icon: ShieldCheck },
    rejected: { tone: 'danger', icon: XCircle },
  };
  const s = map[st];
  return (
    <Pill tone={s.tone} icon={s.icon}>
      {t.reviewStatus[st]}
    </Pill>
  );
}

const FLAG_STATUS: Record<FlagStatus, { tone: Tone; icon: LucideIcon }> = {
  open: { tone: 'warning', icon: Flag },
  investigating: { tone: 'info', icon: Clock },
  escalated: { tone: 'danger', icon: AlertTriangle },
  legitimate: { tone: 'success', icon: CheckCircle2 },
  rejected: { tone: 'danger', icon: Ban },
};

export function FlagStatusPill({ status }: { status: FlagStatus }) {
  const t = useMessages(rewardsMessages);
  const s = FLAG_STATUS[status] ?? FLAG_STATUS.open;
  return (
    <Pill tone={s.tone} icon={s.icon}>
      {t.flagStatus[status] ?? status}
    </Pill>
  );
}

const CAMPAIGN_STATUS: Record<CampaignStatus, { tone: Tone; icon: LucideIcon }> = {
  draft: { tone: 'neutral', icon: PencilLine },
  active: { tone: 'success', icon: Play },
  paused: { tone: 'warning', icon: Pause },
  ended: { tone: 'neutral', icon: Square },
};

export function CampaignStatusPill({ status }: { status: CampaignStatus }) {
  const t = useMessages(rewardsMessages);
  const s = CAMPAIGN_STATUS[status] ?? CAMPAIGN_STATUS.draft;
  return (
    <Pill tone={s.tone} icon={s.icon}>
      {t.campaignStatus[status] ?? status}
    </Pill>
  );
}

/** On/off switch state as text + icon */
export function SwitchState({ on }: { on: boolean }) {
  const t = useMessages(rewardsMessages);
  return on ? (
    <Pill tone="success" icon={CheckCircle2}>
      {t.overview.on}
    </Pill>
  ) : (
    <Pill tone="neutral" icon={XCircle}>
      {t.overview.off}
    </Pill>
  );
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

/** "1.234 P" / "+1.234 P" */
export function usePoints() {
  const f = useFormat();
  const t = useMessages(rewardsMessages);
  return useCallback(
    (n: number | null | undefined, signed = false) => {
      if (n == null) return '–';
      const s = f.number(Math.abs(n));
      const sign = n < 0 ? '−' : signed && n > 0 ? '+' : '';
      return t.common.pointsValue(`${sign}${s}`);
    },
    [f, t]
  );
}

export function PointsCell({ value, signed }: { value: number; signed?: boolean }) {
  const pts = usePoints();
  return (
    <span className={cn('tabular-nums font-semibold', signed && value < 0 ? 'text-red-700' : signed && value > 0 ? 'text-pine' : 'text-charcoal')}>
      {pts(value, signed)}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  scope,
  icon: Icon,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  scope?: string;
  icon?: LucideIcon;
  emphasis?: boolean;
}) {
  return (
    <div className={cn('min-w-0 rounded-2xl border bg-white p-4 shadow-sm', emphasis ? 'border-pine/30' : 'border-border')}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-charcoal [hyphens:auto]">{label}</p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-pine" aria-hidden="true" />}
      </div>
      <p className="mt-1 break-words text-2xl font-bold tabular-nums text-pine-dark">{value}</p>
      {(scope || hint) && (
        <p className="mt-1 text-xs text-muted-grey">
          {scope && <span className="mr-1 rounded bg-cream px-1.5 py-0.5 font-semibold uppercase tracking-wide text-[10px] text-charcoal">{scope}</span>}
          {hint}
        </p>
      )}
    </div>
  );
}

/** Real timestamp → calendar day in Berlin ("03.12.2026") */
export function useDay() {
  const f = useFormat();
  return useCallback(
    (v: string | null | undefined) =>
      v ? new Date(v).toLocaleDateString(f.tag, { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }) : '–',
    [f]
  );
}

// ---------------------------------------------------------------------------
// Date range presets (Berlin calendar days, YYYY-MM-DD, inclusive)
// ---------------------------------------------------------------------------

export const RANGE_PRESETS = ['today', 'd7', 'd30', 'd90', 'thisMonth', 'lastMonth', 'custom'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};

export function presetRange(preset: RangePreset, today = berlinToday()): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'd7':
      return { from: addDays(today, -6), to: today };
    case 'd90':
      return { from: addDays(today, -89), to: today };
    case 'thisMonth':
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: today };
    case 'lastMonth':
      return { from: iso(new Date(Date.UTC(y, m - 2, 1))), to: iso(new Date(Date.UTC(y, m - 1, 0))) };
    case 'd30':
    default:
      return { from: addDays(today, -29), to: today };
  }
}

export const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Preset select (+ from/to inputs for a custom range) */
export function DateRangeBar({
  preset,
  from,
  to,
  onChange,
}: {
  preset: RangePreset;
  from: string;
  to: string;
  onChange: (next: { range: RangePreset; from?: string; to?: string }) => void;
}) {
  const t = useMessages(rewardsMessages);
  const ids = { preset: useId(), from: useId(), to: useId() };
  const [draft, setDraft] = useState({ from, to });
  const [error, setError] = useState<string | null>(null);
  const [lastKey, setLastKey] = useState(`${from}|${to}`);
  if (`${from}|${to}` !== lastKey) {
    setLastKey(`${from}|${to}`);
    setDraft({ from, to });
  }

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full space-y-1.5 sm:w-48">
        <Label htmlFor={ids.preset}>{t.range.label}</Label>
        <NativeSelect
          id={ids.preset}
          value={preset}
          onChange={(e) => {
            const next = e.target.value as RangePreset;
            setError(null);
            if (next === 'custom') onChange({ range: 'custom', from, to });
            else onChange({ range: next });
          }}
        >
          {RANGE_PRESETS.map((p) => (
            <option key={p} value={p}>
              {t.range.presets[p]}
            </option>
          ))}
        </NativeSelect>
      </div>
      {preset === 'custom' && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!isDay(draft.from) || !isDay(draft.to) || draft.from > draft.to) {
              setError(t.range.invalid);
              return;
            }
            setError(null);
            onChange({ range: 'custom', from: draft.from, to: draft.to });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={ids.from}>{t.range.from}</Label>
            <Input id={ids.from} type="date" value={draft.from} onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))} className="w-40" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.to}>{t.range.to}</Label>
            <Input id={ids.to} type="date" value={draft.to} onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))} className="w-40" />
          </div>
          <Button type="submit" variant="outline">
            {t.range.apply}
          </Button>
          {error && (
            <p role="alert" className="w-full text-xs font-medium text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

/** Resolve the date range from URL values (range / from / to) */
export function resolveRange(values: { range?: string; from?: string; to?: string }, fallback: RangePreset = 'd30') {
  const preset = (RANGE_PRESETS as readonly string[]).includes(values.range ?? '') ? (values.range as RangePreset) : fallback;
  if (preset === 'custom') {
    const def = presetRange('d30');
    const from = values.from && isDay(values.from) ? values.from : def.from;
    const to = values.to && isDay(values.to) ? values.to : def.to;
    return { preset, from, to };
  }
  return { preset, ...presetRange(preset) };
}

// ---------------------------------------------------------------------------
// CSV export
// ---------------------------------------------------------------------------

export function ExportCsvButton({ path, filename }: { path: string; filename: string }) {
  const t = useMessages(rewardsMessages);
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadFile(path, filename);
          toast.success(t.common.exportDone);
        } catch {
          toast.error(t.common.exportFailed);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="mr-2 h-4 w-4" aria-hidden="true" />}
      {t.common.exportCsv}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Errors & ids
// ---------------------------------------------------------------------------

/** Translates rewards API errors (incl. CAMPAIGN_CONFLICT) – falls back to the shared translator */
export function useRewardsErrorText() {
  const t = useMessages(rewardsMessages);
  const errorText = useErrorText();
  return useCallback(
    (err: unknown) => {
      // Already localized by the caller (e.g. a partly finished correction)
      if (err instanceof Error && (err as Error & { localized?: boolean }).localized) return err.message;
      if (err instanceof ApiError) {
        if (err.code === 'CAMPAIGN_CONFLICT') {
          const m = err.message.match(/^"(.+)" is already running/);
          return t.errors.campaignConflict(m?.[1] ?? '');
        }
        if (err.status === 422 && Array.isArray(err.details)) {
          for (const d of err.details) {
            const known = t.errors.server[d.message];
            if (known) return known;
          }
        }
        const known = t.errors.server[err.message];
        if (known) return known;
      }
      return errorText(err);
    },
    [t, errorText]
  );
}

/** Idempotency key for one dialog session (double clicks / retries are booked once) */
export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Name + e-mail of a person, with a fallback */
export function PersonLabel({ person, href }: { person: { id?: string; name?: string; email?: string } | null | undefined; href?: string }) {
  const t = useMessages(rewardsMessages);
  if (!person) return <span className="text-muted-grey">{t.common.unknownCustomer}</span>;
  const name = person.name || t.common.unknownCustomer;
  return (
    <span className="block min-w-0">
      {href ? (
        <Link href={href} className="font-medium text-pine hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {name}
        </Link>
      ) : (
        <span className="font-medium text-charcoal">{name}</span>
      )}
      {person.email && <span className="block break-all text-xs text-muted-grey">{person.email}</span>}
    </span>
  );
}
