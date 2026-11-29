'use client';

// Cleaner availability, kept simple for phones:
//   1. "Can customers book you?" (backend `bookable`, refreshed after every save)
//   2. Where (home postcode + travel radius)
//   3. When (weekly hours, presets; split days / week A/B under "more options")
//   4. Days off / holiday
//   5. More options: single-day changes, workload limits, services/extras
// Every save clears the backend slot cache, so customers see changes at once.
import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarOff, CheckCircle2, ChevronDown, Info, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { Switch } from '@/componets/ui/switch';
import { RequireRole } from '@/lib/auth';
import { api, ApiError } from '@/lib/api';
import { translateApiMessage } from '@/lib/i18n/api-errors';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import type { Holiday, WorkerOverview } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ErrorState } from '@/app/admin/_components/states';
import { useApi, useErrorText } from '@/app/admin/_components/use-api';

import autoMessages from '../_auto-messages';
import {
  type AutoWeekly,
  type AvailabilityResponse,
  type AvailabilitySettings,
  type Bookable,
  type MatchingProfile,
  type WeekKey,
  OverridesCalendar,
  SkillsCard,
  WorkloadCard,
  isAutoMode,
} from '../_components/auto-assign';
import portalMessages from '../_portal-messages';
import { berlinToday } from '../_components/job-flow';
import { NotAvailable, PageSkeleton, PageTitle, PortalCard } from '../_components/portal-ui';
import { canEditProfile, useWorkerOverview } from '../_components/worker-context';
import pageMessages, { type BookableProblem } from './_messages';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const RADII = [3, 5, 10, 15, 20, 30, 40];
const POSTCODE_ID = 'home-plz';
const HOURS_ID = 'hours';
/** First control of the hours card (Monday switch) */
const HOURS_FOCUS_ID = 'day-1';
/** 05:00 … 23:30 in 30-minute steps */
const TIMES = Array.from({ length: 38 }, (_, i) => {
  const m = 5 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
});

type Range = { start: string; end: string; weeks: WeekKey };
type DayState = { on: boolean; ranges: Range[] };
type Week = Record<number, DayState>;

const DEFAULT_RANGE: Range = { start: '08:00', end: '16:00', weeks: 'all' };

const toWeek = (windows: AutoWeekly[]): Week => {
  const week: Week = {};
  WEEKDAYS.forEach((d) => {
    const ranges = windows
      .filter((w) => w.weekday === d)
      .map((w) => ({ start: w.start, end: w.end, weeks: w.weeks ?? 'all' }))
      .sort((a, b) => a.start.localeCompare(b.start));
    week[d] = { on: ranges.length > 0, ranges: ranges.length ? ranges : [{ ...DEFAULT_RANGE }] };
  });
  return week;
};

const toWindows = (week: Week): AutoWeekly[] =>
  WEEKDAYS.flatMap((d) =>
    week[d].on
      ? [...week[d].ranges].sort((a, b) => a.start.localeCompare(b.start)).map((r) => ({ weekday: d, start: r.start, end: r.end, weeks: r.weeks }))
      : []
  );

const sameWindows = (a: AutoWeekly[], b: AutoWeekly[]) => {
  const key = (l: AutoWeekly[]) =>
    l
      .map((w) => `${w.weekday}|${w.start}|${w.end}|${w.weeks ?? 'all'}`)
      .sort()
      .join(',');
  return key(a) === key(b);
};

const isAdvancedDay = (day: DayState) => day.ranges.length > 1 || day.ranges.some((r) => r.weeks !== 'all');

const preset = (days: number[], start: string, end: string): Week => {
  const week: Week = {};
  WEEKDAYS.forEach((d) => {
    week[d] = { on: days.includes(d), ranges: [{ start, end, weeks: 'all' }] };
  });
  return week;
};

const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** Scroll to a field/section and focus it (fix links in the "can customers book you" card) */
const goTo = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.focus({ preventScroll: true });
};

/** "Mo–Fr 08:00–18:00; Sa 09:00–14:00" */
function useHoursText() {
  const short = useMessages(portalMessages).availability.weekdaysShort;
  const at = useMessages(autoMessages);
  return (windows: AutoWeekly[]) => {
    const keyOf = (d: number) =>
      windows
        .filter((w) => w.weekday === d)
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((w) => `${w.start}–${w.end}${w.weeks && w.weeks !== 'all' ? ` (${at.weeks[w.weeks]})` : ''}`)
        .join(', ');
    const groups: { from: number; to: number; text: string }[] = [];
    WEEKDAYS.forEach((d) => {
      const text = keyOf(d);
      if (!text) return;
      const last = groups[groups.length - 1];
      if (last && last.to === d - 1 && last.text === text) last.to = d;
      else groups.push({ from: d, to: d, text });
    });
    return groups
      .map((g) => `${short[g.from - 1]}${g.to > g.from ? `–${short[g.to - 1]}` : ''} ${g.text}`)
      .join('; ');
  };
}

// ---------------------------------------------------------------------------
// 1. Can customers book you?
// ---------------------------------------------------------------------------

function BookableCard({ bookable }: { bookable: Bookable }) {
  const t = useMessages(pageMessages);
  if (bookable.ok) {
    return (
      <section role="status" className="flex items-start gap-3 rounded-2xl border-2 border-pine/40 bg-mint p-4 text-pine-dark">
        <CheckCircle2 className="h-7 w-7 shrink-0 text-pine" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-bold">{t.bookYes}</h2>
          <p className="text-sm">{t.bookYesHint}</p>
        </div>
      </section>
    );
  }
  const known = bookable.problems.filter((p): p is BookableProblem => p in t.problems);
  return (
    <section role="alert" aria-labelledby="bookable-title" className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-amber-950">
      <h2 id="bookable-title" className="flex items-center gap-2 text-lg font-bold">
        <AlertTriangle className="h-6 w-6 shrink-0 text-amber-700" aria-hidden="true" />
        {t.bookTitle}
      </h2>
      <p className="mt-1 font-medium">{t.bookNo}</p>
      <ul className="mt-3 space-y-3">
        {known.map((p) => {
          const [title, fix] = t.problems[p];
          return (
            <li key={p} className="rounded-xl border border-amber-300 bg-white p-3">
              <p className="font-semibold text-charcoal">{title}</p>
              <p className="text-sm text-charcoal">{fix}</p>
              {p === 'no_postcode' && (
                <Button type="button" className="mt-2 h-11 w-full sm:w-auto" onClick={() => goTo(POSTCODE_ID)}>
                  {t.fixPostcode}
                </Button>
              )}
              {p === 'no_hours' && (
                <Button type="button" className="mt-2 h-11 w-full sm:w-auto" onClick={() => goTo(HOURS_FOCUS_ID)}>
                  {t.fixHours}
                </Button>
              )}
              {p === 'documents' && (
                <Button asChild className="mt-2 h-11 w-full sm:w-auto">
                  <Link href="/worker/dokumente">{t.fixDocuments}</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 2. Where do you work?
// ---------------------------------------------------------------------------

function WhereCard({ matching, editable, onSaved }: { matching: MatchingProfile; editable: boolean; onSaved: (m: MatchingProfile, b?: Bookable) => void }) {
  const t = useMessages(pageMessages);
  const errorText = useErrorText();
  const { locale } = useLocale();
  const [postcode, setPostcode] = useState(matching.homePostcode || matching.effectivePostcode || '');
  const [km, setKm] = useState(matching.maxTravelKm || 10);
  const [errors, setErrors] = useState<{ postcode?: string; km?: string; form?: string }>({});
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const kmId = useId();
  const disabled = !editable || pending;
  const empty = !postcode.trim();
  const radii = RADII.includes(km) ? RADII : [...RADII, km].sort((a, b) => a - b);

  const save = async () => {
    setErrors({});
    setSaved(false);
    const plz = postcode.trim();
    if (plz && !/^1[0-4]\d{3}$/.test(plz)) return setErrors({ postcode: t.errPostcode });
    setPending(true);
    try {
      const res = await api.put<{ matching: MatchingProfile; bookable?: Bookable }>('/worker/matching-profile', {
        homePostcode: plz,
        maxTravelKm: km,
        excludedServices: matching.excludedServices,
        excludedExtras: matching.excludedExtras,
      });
      onSaved(res.matching, res.bookable);
      setSaved(true);
      toast.success(t.whereSaved);
    } catch (err) {
      const fields = err instanceof ApiError ? err.fieldErrors : {};
      if (fields.homePostcode || fields.maxTravelKm) {
        setErrors({
          postcode: fields.homePostcode && translateApiMessage(fields.homePostcode, locale),
          km: fields.maxTravelKm && translateApiMessage(fields.maxTravelKm, locale),
        });
      } else setErrors({ form: errorText(err) });
    } finally {
      setPending(false);
    }
  };

  return (
    <PortalCard id="where" title={t.whereTitle} description={t.whereHint} className="scroll-mt-24">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={POSTCODE_ID} className="text-base">
            {t.postcode} <span aria-hidden="true">*</span>
          </Label>
          <Input
            id={POSTCODE_ID}
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            placeholder="10115"
            value={postcode}
            disabled={disabled}
            aria-invalid={Boolean(errors.postcode) || empty}
            aria-describedby={`${POSTCODE_ID}-hint`}
            onChange={(e) => {
              setPostcode(e.target.value.replace(/\D/g, ''));
              setSaved(false);
            }}
            className={cn('h-12 text-lg tracking-wider', (empty || errors.postcode) && 'border-2 border-amber-500 bg-amber-50')}
          />
          <p id={`${POSTCODE_ID}-hint`} className={cn('text-sm', errors.postcode ? 'text-red-700' : empty ? 'font-medium text-amber-800' : 'text-muted-grey')}>
            {errors.postcode ??
              (empty ? t.postcodeRequired : !matching.homePostcode && matching.effectivePostcode ? t.postcodeUsed(matching.effectivePostcode) : '')}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={kmId} className="text-base">
            {t.radius}
          </Label>
          <select
            id={kmId}
            value={km}
            disabled={disabled}
            onChange={(e) => {
              setKm(Number(e.target.value));
              setSaved(false);
            }}
            className="h-12 w-full rounded-md border border-input bg-white px-3 text-lg"
          >
            {radii.map((n) => (
              <option key={n} value={n}>
                {t.km(n)}
              </option>
            ))}
          </select>
          {errors.km && <p className="text-sm text-red-700">{errors.km}</p>}
        </div>
      </div>
      {errors.form && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {errors.form}
        </p>
      )}
      {editable && (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="button" onClick={save} disabled={pending} className="h-12 w-full text-base sm:w-auto">
            {pending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> : <Save className="mr-2 h-5 w-5" aria-hidden="true" />}
            {t.saveWhere}
          </Button>
          {saved && (
            <p role="status" className="flex items-center gap-1.5 text-sm font-medium text-pine-dark">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {t.whereSaved}
            </p>
          )}
        </div>
      )}
    </PortalCard>
  );
}

// ---------------------------------------------------------------------------
// 3. When do you work?
// ---------------------------------------------------------------------------

function TimeSelect({ id, label, value, onChange, disabled }: { id: string; label: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const options = TIMES.includes(value) ? TIMES : [...TIMES, value].sort();
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-grey">
        {label}
      </Label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-12 w-full rounded-md border border-input bg-white px-2 text-lg tabular-nums"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
}

function HoursCard({
  settings,
  matching,
  bookable,
  editable,
  auto,
  onSaved,
}: {
  settings: AvailabilitySettings;
  matching: MatchingProfile;
  bookable?: Bookable;
  editable: boolean;
  auto: boolean;
  onSaved: (s: AvailabilitySettings, b?: Bookable) => void;
}) {
  const t = useMessages(pageMessages);
  const pt = useMessages(portalMessages).availability;
  const at = useMessages(autoMessages);
  const { locale } = useLocale();
  const errorText = useErrorText();
  const hoursText = useHoursText();
  const { setData } = useWorkerOverview();
  const [week, setWeek] = useState<Week>(() => toWeek(settings.weekly));
  const [advanced, setAdvanced] = useState(() => WEEKDAYS.some((d) => isAdvancedDay(toWeek(settings.weekly)[d])));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dayErrors, setDayErrors] = useState<Record<number, string>>({});
  const [justSaved, setJustSaved] = useState(false);
  const advancedId = useId();
  const disabled = !editable || pending;
  const windows = useMemo(() => toWindows(week), [week]);
  const dirty = !sameWindows(windows, settings.weekly);

  const change = (fn: (w: Week) => Week) => {
    setWeek(fn);
    setJustSaved(false);
    setDayErrors({});
    setError(null);
  };
  const updateDay = (d: number, patch: Partial<DayState>) => change((w) => ({ ...w, [d]: { ...w[d], ...patch } }));
  const updateRange = (d: number, i: number, patch: Partial<Range>) =>
    change((w) => ({ ...w, [d]: { ...w[d], ranges: w[d].ranges.map((r, j) => (j === i ? { ...r, ...patch } : r)) } }));

  const save = async () => {
    setError(null);
    const errs: Record<number, string> = {};
    WEEKDAYS.forEach((d) => {
      const day = week[d];
      if (!day.on) return;
      const sorted = [...day.ranges].sort((a, b) => a.start.localeCompare(b.start));
      if (sorted.some((r) => !r.start || !r.end || r.start >= r.end)) errs[d] = pt.errRange;
      else if (sorted.some((r, i) => sorted.slice(0, i).some((p) => r.start < p.end && (p.weeks === 'all' || r.weeks === 'all' || p.weeks === r.weeks))))
        errs[d] = pt.errOverlap;
    });
    setDayErrors(errs);
    if (Object.keys(errs).length) return;
    // Board mode: no days = flexible (all times). Auto mode needs a pattern.
    if (windows.length === 0 && auto) return setError(t.errNoDay);
    if (windows.length > 42) return setError(pt.errTooMany);

    setPending(true);
    try {
      const res = await api.put<{ settings: AvailabilitySettings; bookable?: Bookable }>('/worker/availability', { weekly: windows });
      onSaved(res.settings, res.bookable);
      setWeek(toWeek(res.settings.weekly));
      setData((prev) =>
        prev ? ({ ...prev, availabilityPrompt: null, worker: { ...prev.worker, availability: res.settings.weekly } } as WorkerOverview) : prev
      );
      setJustSaved(true);
      toast.success(pt.hoursSaved);
    } catch (err) {
      // Field errors look like "weekly.3.start" – show them on that day
      const fields = err instanceof ApiError ? err.fieldErrors : {};
      const perDay: Record<number, string> = {};
      let rest: string | null = null;
      for (const [field, message] of Object.entries(fields)) {
        const m = /^weekly\.(\d+)/.exec(field);
        const day = m ? windows[Number(m[1])]?.weekday : undefined;
        if (day) perDay[day] = translateApiMessage(message, locale);
        else rest = translateApiMessage(message, locale);
      }
      setDayErrors(perDay);
      setError(Object.keys(perDay).length ? rest : rest ?? errorText(err));
    } finally {
      setPending(false);
    }
  };

  const savedText = hoursText(settings.weekly);
  const summary = !settings.weekly.length
    ? auto
      ? t.summaryNoHours
      : t.summaryFlexible
    : bookable?.ok && matching.effectivePostcode
      ? t.summary(savedText, matching.maxTravelKm, matching.effectivePostcode)
      : t.summaryNotYet(savedText);

  return (
    <PortalCard id={HOURS_ID} title={t.whenTitle} description={t.whenHint} className="scroll-mt-24 focus:outline-none">
      <p
        className={cn(
          'mb-4 rounded-xl border px-3 py-2 text-sm font-medium',
          settings.weekly.length && bookable?.ok ? 'border-pine/30 bg-mint text-pine-dark' : 'border-amber-300 bg-amber-50 text-amber-900'
        )}
      >
        {summary}
      </p>

      {editable && (
        <div className="mb-2">
          <p className="mb-2 text-sm font-medium text-charcoal">{t.presets}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Button type="button" variant="outline" className="h-11" disabled={disabled} onClick={() => change(() => preset([1, 2, 3, 4, 5], '08:00', '18:00'))}>
              {t.presetWeekdays}
            </Button>
            <Button type="button" variant="outline" className="h-11" disabled={disabled} onClick={() => change(() => preset([1, 2, 3, 4, 5, 6, 7], '08:00', '20:00'))}>
              {t.presetEveryDay}
            </Button>
            <Button type="button" variant="outline" className="h-11" disabled={disabled} onClick={() => change(() => preset([], '08:00', '16:00'))}>
              {t.presetClear}
            </Button>
          </div>
        </div>
      )}

      <ul className="divide-y divide-border">
        {WEEKDAYS.map((d) => {
          const day = week[d];
          const dayName = pt.weekdays[d - 1];
          const switchId = `day-${d}`;
          const full = advanced || isAdvancedDay(day);
          const ranges = full ? day.ranges : day.ranges.slice(0, 1);
          return (
            <li key={d} className="py-3">
              <div className="flex min-h-[48px] items-center justify-between gap-3">
                <Label htmlFor={switchId} className={cn('text-base font-semibold', day.on ? 'text-charcoal' : 'text-muted-grey')}>
                  {dayName}
                </Label>
                <div className="flex items-center gap-3">
                  <span className={cn('text-sm', day.on ? 'font-medium text-pine-dark' : 'text-muted-grey')}>{day.on ? t.on : t.off}</span>
                  <Switch
                    id={switchId}
                    checked={day.on}
                    onCheckedChange={(on) => updateDay(d, { on })}
                    disabled={disabled}
                    className="scale-125 data-[state=checked]:bg-pine"
                  />
                </div>
              </div>
              {day.on && (
                <div className="mt-1 space-y-2">
                  {ranges.map((r, i) => (
                    <div key={i} className="flex items-end gap-2">
                      <TimeSelect id={`${switchId}-${i}-from`} label={t.from} value={r.start} disabled={disabled} onChange={(start) => updateRange(d, i, { start })} />
                      <TimeSelect id={`${switchId}-${i}-to`} label={t.to} value={r.end} disabled={disabled} onChange={(end) => updateRange(d, i, { end })} />
                      {full && (
                        <div className="min-w-0 flex-1 space-y-1">
                          <Label htmlFor={`${switchId}-${i}-weeks`} className="text-xs text-muted-grey">
                            {at.weeksLabel}
                          </Label>
                          <select
                            id={`${switchId}-${i}-weeks`}
                            value={r.weeks}
                            onChange={(e) => updateRange(d, i, { weeks: e.target.value as WeekKey })}
                            disabled={disabled}
                            className="h-12 w-full rounded-md border border-input bg-white px-2 text-base"
                          >
                            {(['all', 'A', 'B'] as const).map((w) => (
                              <option key={w} value={w}>
                                {at.weeks[w]}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {full && day.ranges.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-12 w-11 shrink-0 p-0 text-muted-grey"
                          disabled={disabled}
                          aria-label={pt.removeRange(dayName)}
                          onClick={() => updateDay(d, { ranges: day.ranges.filter((_, j) => j !== i) })}
                        >
                          <X className="h-5 w-5" aria-hidden="true" />
                        </Button>
                      )}
                    </div>
                  ))}
                  {full && day.ranges.length < 6 && editable && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-11 px-2 text-pine"
                      disabled={disabled}
                      onClick={() => {
                        const last = day.ranges[day.ranges.length - 1];
                        updateDay(d, { ranges: [...day.ranges, { start: last?.end ?? '13:00', end: '18:00', weeks: 'all' }] });
                      }}
                    >
                      <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
                      {pt.addRange}
                      <span className="sr-only"> ({dayName})</span>
                    </Button>
                  )}
                </div>
              )}
              {dayErrors[d] && (
                <p role="alert" className="mt-1 text-sm text-red-700">
                  {dayErrors[d]}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {!auto && windows.length === 0 && <p className="mt-2 text-sm text-muted-grey">{t.flexibleHint}</p>}

      <details className="group/more mt-3 rounded-xl border border-border bg-cream/40">
        <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 px-3 text-sm font-medium text-pine-dark [&::-webkit-details-marker]:hidden">
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open/more:rotate-180" aria-hidden="true" />
          {t.moreHours}
        </summary>
        <div className="space-y-2 px-3 pb-3">
          <div className="flex min-h-[48px] items-center justify-between gap-3">
            <Label htmlFor={advancedId} className="text-sm text-charcoal">
              {t.advancedSwitch}
            </Label>
            <Switch id={advancedId} checked={advanced} onCheckedChange={setAdvanced} disabled={disabled} className="data-[state=checked]:bg-pine" />
          </div>
          <p className="text-sm text-muted-grey">{t.advancedHint}</p>
          {settings.currentWeek && <p className="text-sm text-muted-grey">{at.currentWeek(settings.currentWeek)}</p>}
        </div>
      </details>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {editable && (
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-2 mt-4 flex flex-col gap-2 rounded-xl bg-white/95 px-2 py-2 shadow-sm sm:static sm:mx-0 sm:flex-row sm:items-center sm:bg-transparent sm:p-0 sm:shadow-none">
          <Button type="button" onClick={save} disabled={pending} className="h-12 w-full text-base sm:w-auto">
            {pending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> : <Save className="mr-2 h-5 w-5" aria-hidden="true" />}
            {pt.saveHours}
          </Button>
          {dirty ? (
            <p className="text-sm font-medium text-amber-800">
              {t.unsaved} {t.presetHint}
            </p>
          ) : (
            justSaved && (
              <p role="status" className="flex items-center gap-1.5 text-sm font-medium text-pine-dark">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {t.saved}
              </p>
            )
          )}
        </div>
      )}
    </PortalCard>
  );
}

// ---------------------------------------------------------------------------
// 4. Days off / holiday
// ---------------------------------------------------------------------------

function Holidays({ holidays, editable }: { holidays: Holiday[]; editable: boolean }) {
  const t = useMessages(portalMessages).availability;
  const pm = useMessages(pageMessages);
  const f = useFormat();
  const errorText = useErrorText();
  const { setData } = useWorkerOverview();
  const today = berlinToday();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ids = { from: useId(), to: useId(), note: useId() };

  const store = (list: Holiday[]) =>
    setData((prev) => (prev ? { ...prev, worker: { ...prev.worker, holidays: list.filter((h) => h.to >= today) } } : prev));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const end = to || from;
    if (!from || end < from) return setError(t.errHolidayDates);
    if (from < today) return setError(t.errHolidayPast);
    setPending(true);
    try {
      const res = await api.post<{ holidays: Holiday[] }>('/worker/holidays', { from, to: end, note: note.trim() });
      store(res.holidays);
      setFrom('');
      setTo('');
      setNote('');
      toast.success(t.holidayAdded);
    } catch (err) {
      // 409: a job is already accepted in that period – the translated server message names it
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  };

  const remove = async (id: string) => {
    setDeleting(id);
    try {
      const res = await api.delete<{ holidays: Holiday[] }>(`/worker/holidays/${id}`);
      store(res.holidays);
      toast.success(t.holidayRemoved);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <PortalCard id="days-off" title={pm.daysOffTitle} description={t.holidaysHint}>
      {holidays.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-4 text-sm text-muted-grey">
          <CalendarOff className="h-4 w-4" aria-hidden="true" />
          {t.noHolidays}
        </p>
      ) : (
        <ul className="space-y-2">
          {holidays.map((h) => {
            const range = h.from === h.to ? f.date(h.from) : `${f.date(h.from)} – ${f.date(h.to)}`;
            return (
              <li key={h.id} className="flex items-center gap-3 rounded-xl border border-border bg-cream/50 px-4 py-2">
                <CalendarOff className="h-5 w-5 shrink-0 text-pine" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-charcoal">{range}</p>
                  <p className="text-sm text-muted-grey">
                    {t.days(dayCount(h.from, h.to))}
                    {h.from <= today && ` · ${t.current}`}
                    {h.note && ` · ${h.note}`}
                  </p>
                </div>
                {editable && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 w-11 shrink-0 p-0 text-red-700 hover:bg-red-50 hover:text-red-800"
                    disabled={deleting !== null}
                    aria-label={t.deleteHoliday(range)}
                    onClick={() => remove(h.id)}
                  >
                    {deleting === h.id ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Trash2 className="h-5 w-5" aria-hidden="true" />}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editable && (
        <form onSubmit={add} noValidate className="mt-5 space-y-3 border-t border-border pt-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={ids.from}>{t.holidayFrom}</Label>
              <Input
                id={ids.from}
                type="date"
                min={today}
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  if (!to || to < e.target.value) setTo(e.target.value);
                }}
                disabled={pending}
                required
                className="h-12 text-base"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={ids.to}>{t.holidayTo}</Label>
              <Input id={ids.to} type="date" min={from || today} value={to} onChange={(e) => setTo(e.target.value)} disabled={pending} className="h-12 text-base" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={ids.note}>{t.holidayNote}</Label>
            <Input
              id={ids.note}
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.holidayNotePlaceholder}
              disabled={pending}
              className="h-12 text-base"
            />
          </div>
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="h-12 w-full text-base sm:w-auto">
            {pending ? <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" /> : <Plus className="mr-2 h-5 w-5" aria-hidden="true" />}
            {t.addHoliday}
          </Button>
        </form>
      )}
    </PortalCard>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function AvailabilityPage() {
  const { availability: t, common } = useMessages(portalMessages);
  const pm = useMessages(pageMessages);
  const at = useMessages(autoMessages);
  const { data, error, reload } = useWorkerOverview();
  const extra = useApi<AvailabilityResponse>(data ? '/worker/availability' : null);
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return <PageSkeleton label={common.loading} />;
  if (extra.error && !extra.data) return <ErrorState message={extra.error} onRetry={extra.reload} />;
  if (!extra.data) return <PageSkeleton label={common.loading} />;

  const editable = canEditProfile(data);
  const auto = isAutoMode(data);
  const rules = auto ? at.autoRules : t.rules;
  const { settings, matching, bookable } = extra.data;
  const setSettings = (next: AvailabilitySettings, b?: Bookable) =>
    extra.setData((prev) => (prev ? { ...prev, settings: next, bookable: b ?? prev.bookable } : prev));
  const setMatching = (next: MatchingProfile, b?: Bookable) => {
    extra.setData((prev) => (prev ? { ...prev, matching: next, bookable: b ?? prev.bookable } : prev));
    reload(); // dashboard prompt ("enter your postcode") follows the new profile
  };

  return (
    <div className="space-y-5">
      <PageTitle title={t.title} subtitle={t.subtitle} />
      {!editable && <NotAvailable text={common.locked} />}

      {bookable && <BookableCard bookable={bookable} />}
      <WhereCard matching={matching} editable={editable} onSaved={setMatching} />
      <HoursCard settings={settings} matching={matching} bookable={bookable} editable={editable} auto={auto} onSaved={setSettings} />
      <Holidays holidays={data.worker.holidays} editable={editable} />

      <details className="group">
        <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 rounded-2xl border border-border bg-white px-5 py-3 shadow-sm [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="block text-lg font-semibold text-pine-dark">{pm.moreTitle}</span>
            <span className="block text-sm text-muted-grey">{pm.moreHint}</span>
          </span>
          <ChevronDown className="h-5 w-5 shrink-0 text-pine transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-4 space-y-5">
          <OverridesCalendar settings={settings} editable={editable} onSaved={setSettings} />
          <WorkloadCard settings={settings} editable={editable} onSaved={setSettings} />
          <SkillsCard matching={matching} editable={editable} onSaved={setMatching} title={pm.skillsTitle} hint={pm.skillsHint} saveLabel={pm.saveSkills} />
          <section aria-labelledby="rules-title" className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sky-900">
            <h2 id="rules-title" className="flex items-center gap-2 text-sm font-semibold">
              <Info className="h-4 w-4" aria-hidden="true" />
              {pm.rulesTitle}
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </section>
        </div>
      </details>
    </div>
  );
}

export default function WorkerAvailabilityPage() {
  return (
    <RequireRole roles={['worker']}>
      <AvailabilityPage />
    </RequireRole>
  );
}
