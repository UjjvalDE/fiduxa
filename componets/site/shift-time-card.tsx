'use client';

// Booked vs. actual times of a job: original start/end, actual arrival,
// late-start recovery (not billable), paid extensions, pending extension,
// total duration, expected end and the history of every time change.
// Used on the customer booking detail and the cleaner job detail.
import { Clock } from 'lucide-react';

import { useFormat, useMessages } from '@/lib/i18n/client';
import type { ShiftTime } from '@/lib/types';
import { cn } from '@/lib/utils';

import shiftTimeMessages from './shift-time-messages';

const berlinTime = (iso: string, tag: string) => new Date(iso).toLocaleTimeString(tag, { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });

function Row({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <>
      <dt className="text-muted-grey">{label}</dt>
      <dd className={cn('m-0 tabular-nums', strong && 'font-bold text-pine-dark')}>{children}</dd>
    </>
  );
}

export function ShiftTimeCard({ shift, audience, className }: { shift: ShiftTime | null | undefined; audience: 'customer' | 'worker'; className?: string }) {
  const t = useMessages(shiftTimeMessages);
  const f = useFormat();
  if (!shift) return null;
  const changed = shift.recoveredMinutes > 0 || shift.unrecoveredMinutes > 0 || shift.extensionMinutes > 0;
  // Nothing happened yet (no start, no extension) → no card
  if (!shift.actualStartAt && shift.log.length === 0 && !changed) return null;

  const late = shift.lateMinutes ?? 0;
  // The other party answers: a customer request waits for the cleaner and vice versa
  const waitingFor = (origin: 'cleaner' | 'customer') => (origin === 'cleaner' ? 'customer' : 'worker');

  const logText = (e: ShiftTime['log'][number]) => {
    const min = e.minutes ?? 0;
    switch (e.type) {
      case 'started':
        return t.log.started(min);
      case 'late_start':
        return t.log.late_start(min, e.fromEnd, e.toEnd);
      case 'extension_active':
        return t.log.extension_active(min, e.fromEnd, e.toEnd);
      default:
        return t.log[e.type](min);
    }
  };

  return (
    <section aria-labelledby="shift-time-title" className={cn('rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-6', className)}>
      <h2 id="shift-time-title" className="m-0 flex items-center gap-2 text-lg font-bold tracking-tight text-pine-dark">
        <Clock className="h-5 w-5 text-pine" aria-hidden="true" /> {t.title}
      </h2>
      <dl className="m-0 mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <Row label={t.booked}>
          {f.slot(shift.scheduledStart, shift.originalEnd)} · {f.hours(shift.originalDurationMinutes)}
        </Row>
        {shift.actualStartAt && (
          <Row label={t.arrival}>
            {berlinTime(shift.actualStartAt, f.tag)} ·{' '}
            <span className={cn(late > shift.graceMinutes && 'font-semibold text-amber-800')}>
              {late > 0 ? t.late(late) : t.onTime}
              {late > 0 && late <= shift.graceMinutes ? ` (${t.withinGrace(shift.graceMinutes)})` : ''}
            </span>
          </Row>
        )}
        {shift.recoveredMinutes > 0 && (
          <Row label={t.recovered}>{audience === 'worker' ? t.recoveredValueWorker(shift.recoveredMinutes) : t.recoveredValue(shift.recoveredMinutes)}</Row>
        )}
        {shift.extensionMinutes > 0 && <Row label={t.extension}>{t.extensionValue(shift.extensionMinutes)}</Row>}
        {shift.pending && (
          <Row label={t.pending}>
            {shift.pending.status === 'open' ? t.pendingOpen(shift.pending.minutes) : t.pendingProposed(shift.pending.minutes, waitingFor(shift.pending.origin))}
          </Row>
        )}
        <Row label={t.total}>{f.hours(shift.totalDurationMinutes)}</Row>
        <Row label={t.expectedEnd} strong>
          {shift.expectedEnd || '–'}
        </Row>
      </dl>
      {shift.unrecoveredMinutes > 0 && (
        <p className="mb-0 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {audience === 'worker' && shift.cappedBy ? t.unrecoveredWorker(shift.unrecoveredMinutes, shift.cappedBy) : t.unrecovered(shift.unrecoveredMinutes)}
        </p>
      )}
      {shift.log.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-grey">{t.logTitle}</h3>
          <ol className="m-0 mt-2 grid list-none gap-1.5 p-0 text-sm">
            {shift.log.map((e, i) => (
              <li key={`${e.type}-${e.at}-${i}`} className="flex flex-wrap gap-x-2">
                <span className="tabular-nums text-muted-grey">{f.dateTime(e.at)}</span>
                <span className="text-charcoal">
                  {logText(e)}
                  {e.byRole !== 'system' && <span className="text-muted-grey"> · {t.by[e.byRole]}</span>}
                  {e.note && <span className="block text-xs text-muted-grey">{e.note}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
