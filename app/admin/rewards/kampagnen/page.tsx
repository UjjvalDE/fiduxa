'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { BarChart3, Loader2, Megaphone, Pause, PencilLine, Play, Plus, Save, Sparkles, Square, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { Textarea } from '@/componets/ui/tesxtarea';
import { api } from '@/lib/api';
import { useFormat, useLocale, useMessages } from '@/lib/i18n/client';
import { LOCALES, type Locale } from '@/lib/i18n/config';
import { createFormatter } from '@/lib/i18n/format';
import { cn } from '@/lib/utils';

import { centsToInput, parseEuroToCents } from '../../_components/labels';
import { EmptyState, ErrorState, ListSkeleton, NativeSelect, PageHeader, SectionCard } from '../../_components/states';
import { useApi } from '../../_components/use-api';
import { ActionDialog } from '../_components/action-dialog';
import { CampaignStatusPill, StatCard, useRewardsErrorText } from '../_components/rewards-ui';
import { ServicePicker, serviceName } from '../_components/service-picker';
import rewardsMessages from '../_messages';
import { CAMPAIGN_TYPES, type Campaign, type CampaignResults, type CampaignType } from '../_types';

// ---------------------------------------------------------------------------
// Draft <-> API
// ---------------------------------------------------------------------------

type Draft = {
  name: string;
  internalDescription: string;
  publicDescription: Record<Locale, string>;
  type: CampaignType;
  multiplier: string;
  bonusPoints: string;
  referrerPoints: string;
  friendPoints: string;
  eligibleServices: string[];
  minBooking: string;
  startAt: string;
  endAt: string;
  budget: string;
  maxPerCustomer: string;
  maxUses: string;
  stackable: boolean;
};

type Body = {
  name: string;
  internalDescription: string;
  publicDescription: Record<Locale, string>;
  type: CampaignType;
  pointsMultiplier: number;
  bonusPoints: number;
  referrerPoints: number | null;
  friendPoints: number | null;
  eligibleServices: string[];
  minBookingCents: number;
  startAt: string;
  endAt: string;
  budgetPoints: number;
  maxPerCustomerPoints: number;
  maxUses: number;
  stackable: boolean;
};

const pad = (n: number) => String(n).padStart(2, '0');
/** ISO → value for <input type="datetime-local"> (browser time zone) */
const toLocalInput = (iso: string | Date) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const parseLocal = (v: string) => (v && !Number.isNaN(new Date(v).getTime()) ? new Date(v) : null);
const int = (raw: string) => (/^\s*\d+\s*$/.test(raw) ? Number(raw.trim()) : NaN);
const dec = (raw: string) => {
  const v = raw.trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
};

function emptyDraft(): Draft {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 14 * 86400000);
  return {
    name: '',
    internalDescription: '',
    publicDescription: { de: '', en: '', pl: '' },
    type: 'multiplier',
    multiplier: '2',
    bonusPoints: '50',
    referrerPoints: '',
    friendPoints: '',
    eligibleServices: [],
    minBooking: '0',
    startAt: toLocalInput(start),
    endAt: toLocalInput(end),
    budget: '0',
    maxPerCustomer: '0',
    maxUses: '0',
    stackable: false,
  };
}

function toDraft(c: Campaign): Draft {
  return {
    name: c.name,
    internalDescription: c.internalDescription ?? '',
    publicDescription: { de: c.publicDescription?.de ?? '', en: c.publicDescription?.en ?? '', pl: c.publicDescription?.pl ?? '' },
    type: c.type,
    multiplier: String(c.pointsMultiplier ?? 1),
    bonusPoints: String(c.bonusPoints ?? 0),
    referrerPoints: c.referrerPoints == null ? '' : String(c.referrerPoints),
    friendPoints: c.friendPoints == null ? '' : String(c.friendPoints),
    eligibleServices: c.eligibleServices ?? [],
    minBooking: c.minBookingCents ? centsToInput(c.minBookingCents) : '0',
    startAt: toLocalInput(c.startAt),
    endAt: toLocalInput(c.endAt),
    budget: String(c.budgetPoints ?? 0),
    maxPerCustomer: String(c.maxPerCustomerPoints ?? 0),
    maxUses: String(c.maxUses ?? 0),
    stackable: Boolean(c.stackable),
  };
}

function useBuild(draft: Draft) {
  const t = useMessages(rewardsMessages);
  const tf = t.campaigns.form;
  const f = useFormat();
  return useMemo(() => {
    const errors: Record<string, string> = {};
    const range = (key: string, raw: string, min: number, max: number) => {
      const n = int(raw);
      if (!Number.isInteger(n) || n < min || n > max) {
        errors[key] = tf.errNumber(f.number(min), f.number(max));
        return 0;
      }
      return n;
    };
    const name = draft.name.trim();
    if (name.length < 3 || name.length > 120) errors.name = tf.errName;
    const start = parseLocal(draft.startAt);
    const end = parseLocal(draft.endAt);
    if (!start) errors.startAt = tf.errDate;
    if (!end) errors.endAt = tf.errDate;
    if (start && end && end <= start) errors.endAt = tf.errEnd;

    let pointsMultiplier = 1;
    let bonusPoints = 0;
    let referrerPoints: number | null = null;
    let friendPoints: number | null = null;
    if (draft.type === 'multiplier') {
      const m = dec(draft.multiplier);
      if (!(m > 1 && m <= 10)) errors.multiplier = tf.errMultiplier;
      else pointsMultiplier = Math.round(m * 100) / 100;
    }
    if (draft.type === 'bonus') {
      const b = int(draft.bonusPoints);
      if (!(Number.isInteger(b) && b >= 1 && b <= 100000)) errors.bonusPoints = tf.errBonus;
      else bonusPoints = b;
    }
    if (draft.type === 'referral') {
      const r = draft.referrerPoints.trim() === '' ? null : int(draft.referrerPoints);
      const fr = draft.friendPoints.trim() === '' ? null : int(draft.friendPoints);
      const bad = (v: number | null) => v != null && !(Number.isInteger(v) && v >= 0 && v <= 100000);
      if (bad(r)) errors.referrerPoints = tf.errNumber('0', f.number(100000));
      if (bad(fr)) errors.friendPoints = tf.errNumber('0', f.number(100000));
      if (r == null && fr == null) errors.referrerPoints = tf.errReferral;
      referrerPoints = r;
      friendPoints = fr;
    }
    const minCents = draft.minBooking.trim() === '' ? 0 : parseEuroToCents(draft.minBooking);
    if (minCents == null || minCents > 1_000_000) errors.minBooking = tf.errEuro;
    const budgetPoints = range('budget', draft.budget || '0', 0, 100_000_000);
    const maxPerCustomerPoints = range('maxPerCustomer', draft.maxPerCustomer || '0', 0, 1_000_000);
    const maxUses = range('maxUses', draft.maxUses || '0', 0, 10_000_000);

    if (Object.keys(errors).length || !start || !end) return { errors, body: null };
    const body: Body = {
      name,
      internalDescription: draft.internalDescription.trim(),
      publicDescription: { de: draft.publicDescription.de.trim(), en: draft.publicDescription.en.trim(), pl: draft.publicDescription.pl.trim() },
      type: draft.type,
      pointsMultiplier,
      bonusPoints,
      referrerPoints,
      friendPoints,
      eligibleServices: draft.eligibleServices,
      minBookingCents: minCents ?? 0,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      budgetPoints,
      maxPerCustomerPoints,
      maxUses,
      stackable: draft.stackable,
    };
    return { errors, body };
  }, [draft, tf, f]);
}

// ---------------------------------------------------------------------------
// Preview card (what customers see)
// ---------------------------------------------------------------------------

function ruleText(lang: Locale, c: { type: CampaignType; pointsMultiplier: number; bonusPoints: number; referrerPoints: number | null; friendPoints: number | null }) {
  const p = rewardsMessages[lang].campaigns.preview;
  const fmt = createFormatter(lang);
  if (c.type === 'multiplier') return p.multiplier(fmt.number(c.pointsMultiplier, { maximumFractionDigits: 2 }));
  if (c.type === 'bonus') return p.bonus(fmt.number(c.bonusPoints));
  return p.referral(c.referrerPoints == null ? p.standard : fmt.number(c.referrerPoints), c.friendPoints == null ? p.standard : fmt.number(c.friendPoints));
}

function PreviewCard({ draft, body }: { draft: Draft; body: Body | null }) {
  const t = useMessages(rewardsMessages);
  const { locale } = useLocale();
  const [lang, setLang] = useState<Locale>(locale);
  const p = rewardsMessages[lang].campaigns.preview;
  const fmt = createFormatter(lang);
  const day = (d: Date) => d.toLocaleDateString(fmt.tag, { timeZone: 'Europe/Berlin', day: 'numeric', month: 'long', year: 'numeric' });
  const start = parseLocal(draft.startAt);
  const end = parseLocal(draft.endAt);
  const rule = body
    ? ruleText(lang, body)
    : ruleText(lang, {
        type: draft.type,
        pointsMultiplier: dec(draft.multiplier) || 1,
        bonusPoints: int(draft.bonusPoints) || 0,
        referrerPoints: draft.referrerPoints ? int(draft.referrerPoints) : null,
        friendPoints: draft.friendPoints ? int(draft.friendPoints) : null,
      });
  const desc = draft.publicDescription[lang].trim();
  const minCents = parseEuroToCents(draft.minBooking || '0') ?? 0;
  const extras = [
    minCents > 0 ? p.minBooking(fmt.euro(minCents)) : null,
    draft.eligibleServices.length ? p.services(draft.eligibleServices.map((s) => serviceName(s, lang)).join(', ')) : null,
  ].filter(Boolean);

  return (
    <SectionCard title={t.campaigns.preview.title} description={t.campaigns.preview.description}>
      <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label={t.campaigns.preview.language}>
        {LOCALES.map((l) => (
          <Button key={l} type="button" size="sm" variant={l === lang ? 'default' : 'outline'} onClick={() => setLang(l)} aria-pressed={l === lang}>
            {t.campaigns.form.lang[l]}
          </Button>
        ))}
      </div>
      <div lang={lang} className="overflow-hidden rounded-2xl border border-sage bg-gradient-to-br from-mint to-white p-5">
        <span className="inline-flex items-center gap-1 rounded-full bg-pine px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          {p.badge}
        </span>
        <p className="mt-3 text-lg font-bold leading-snug text-pine-dark">{rule}</p>
        {desc ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-charcoal">{desc}</p> : null}
        {extras.length > 0 && <p className="mt-2 text-xs text-muted-grey">{extras.join(' · ')}</p>}
        {start && end && <p className="mt-3 text-xs font-medium text-pine">{p.period(day(start), day(end))}</p>}
      </div>
      {!desc && <p className="mt-2 text-xs text-muted-grey">{t.campaigns.preview.noDescription}</p>}
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// Form
// ---------------------------------------------------------------------------

function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; className?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
      {hint && <p className="text-xs text-muted-grey">{hint}</p>}
      {error && <p className="text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}

function CampaignForm({ campaign, onClose, onSaved }: { campaign: Campaign | null; onClose: () => void; onSaved: (c: Campaign) => void }) {
  const t = useMessages(rewardsMessages);
  const tf = t.campaigns.form;
  const errorText = useRewardsErrorText();
  const [draft, setDraft] = useState<Draft>(() => (campaign ? toDraft(campaign) : emptyDraft()));
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lang, setLang] = useState<Locale>('de');
  const { errors, body } = useBuild(draft);
  const err = (k: string) => (showErrors ? errors[k] : undefined);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const typeLocked = Boolean(campaign && campaign.issuedPoints > 0);

  const submit = async () => {
    if (saving) return;
    setShowErrors(true);
    if (!body) {
      setFormError(tf.fixErrors);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = campaign
        ? await api.patch<{ campaign: Campaign; warning: { code: string; campaign: string } | null }>(`/admin/rewards/campaigns/${campaign._id}`, body)
        : await api.post<{ campaign: Campaign; warning: { code: string; campaign: string } | null }>('/admin/rewards/campaigns', body);
      toast.success(campaign ? tf.saved : tf.created);
      if (res.warning?.code === 'OVERLAP') toast.warning(t.campaigns.overlap(res.warning.campaign));
      onSaved(res.campaign);
    } catch (e) {
      setFormError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <SectionCard
        className="xl:col-span-3"
        title={campaign ? tf.editTitle(campaign.name) : tf.createTitle}
        description={campaign ? tf.prospective : undefined}
        actions={
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label={t.common.close}>
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        }
      >
        <form
          noValidate
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tf.name} hint={tf.nameHint} error={err('name')} className="sm:col-span-2">
              {(id) => <Input id={id} value={draft.name} maxLength={120} onChange={(e) => set('name', e.target.value)} />}
            </Field>
            <Field label={tf.internalDescription} className="sm:col-span-2">
              {(id) => <Textarea id={id} rows={2} maxLength={1000} value={draft.internalDescription} onChange={(e) => set('internalDescription', e.target.value)} />}
            </Field>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{tf.publicDescription}</legend>
            <div className="flex flex-wrap gap-1">
              {LOCALES.map((l) => (
                <Button key={l} type="button" size="sm" variant={l === lang ? 'default' : 'outline'} onClick={() => setLang(l)} aria-pressed={l === lang}>
                  {tf.lang[l]}
                  {draft.publicDescription[l].trim() ? ' ✓' : ''}
                </Button>
              ))}
            </div>
            <Textarea
              aria-label={`${tf.publicDescription} – ${tf.lang[lang]}`}
              lang={lang}
              rows={3}
              maxLength={300}
              value={draft.publicDescription[lang]}
              onChange={(e) => setDraft((d) => ({ ...d, publicDescription: { ...d.publicDescription, [lang]: e.target.value } }))}
            />
            <p className="flex justify-between gap-2 text-xs text-muted-grey">
              <span>{tf.publicHint}</span>
              <span className="tabular-nums">{draft.publicDescription[lang].length}/300</span>
            </p>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tf.type} hint={tf.typeHint[draft.type]}>
              {(id) => (
                <NativeSelect id={id} value={draft.type} disabled={typeLocked} onChange={(e) => set('type', e.target.value as CampaignType)}>
                  {CAMPAIGN_TYPES.map((ty) => (
                    <option key={ty} value={ty}>
                      {t.campaignType[ty]}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            {draft.type === 'multiplier' && (
              <Field label={tf.multiplier} hint={tf.multiplierHint} error={err('multiplier')}>
                {(id) => <Input id={id} inputMode="decimal" value={draft.multiplier} onChange={(e) => set('multiplier', e.target.value)} />}
              </Field>
            )}
            {draft.type === 'bonus' && (
              <Field label={tf.bonusPoints} error={err('bonusPoints')}>
                {(id) => <Input id={id} inputMode="numeric" value={draft.bonusPoints} onChange={(e) => set('bonusPoints', e.target.value)} />}
              </Field>
            )}
            {draft.type === 'referral' && (
              <>
                <Field label={tf.referrerPoints} hint={tf.emptyDefault} error={err('referrerPoints')}>
                  {(id) => <Input id={id} inputMode="numeric" value={draft.referrerPoints} onChange={(e) => set('referrerPoints', e.target.value)} />}
                </Field>
                <Field label={tf.friendPoints} hint={tf.emptyDefault} error={err('friendPoints')}>
                  {(id) => <Input id={id} inputMode="numeric" value={draft.friendPoints} onChange={(e) => set('friendPoints', e.target.value)} />}
                </Field>
              </>
            )}
            <Field label={tf.startAt} error={err('startAt')}>
              {(id) => <Input id={id} type="datetime-local" value={draft.startAt} onChange={(e) => set('startAt', e.target.value)} />}
            </Field>
            <Field label={tf.endAt} error={err('endAt')}>
              {(id) => <Input id={id} type="datetime-local" value={draft.endAt} onChange={(e) => set('endAt', e.target.value)} />}
            </Field>
            <Field label={tf.minBooking} hint={tf.minBookingHint} error={err('minBooking')}>
              {(id) => <Input id={id} inputMode="decimal" value={draft.minBooking} onChange={(e) => set('minBooking', e.target.value)} />}
            </Field>
            <Field label={tf.budget} hint={tf.budgetHint} error={err('budget')}>
              {(id) => <Input id={id} inputMode="numeric" value={draft.budget} onChange={(e) => set('budget', e.target.value)} />}
            </Field>
            <Field label={tf.maxPerCustomer} hint={tf.budgetHint} error={err('maxPerCustomer')}>
              {(id) => <Input id={id} inputMode="numeric" value={draft.maxPerCustomer} onChange={(e) => set('maxPerCustomer', e.target.value)} />}
            </Field>
            <Field label={tf.maxUses} hint={tf.maxUsesHint} error={err('maxUses')}>
              {(id) => <Input id={id} inputMode="numeric" value={draft.maxUses} onChange={(e) => set('maxUses', e.target.value)} />}
            </Field>
          </div>

          <ServicePicker legend={tf.services} hint={tf.servicesHint} value={draft.eligibleServices} onChange={(v) => set('eligibleServices', v)} />

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3">
            <input type="checkbox" checked={draft.stackable} onChange={(e) => set('stackable', e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#174D3A]" />
            <span>
              <span className="block text-sm font-medium text-charcoal">{tf.stackable}</span>
              <span className="block text-xs text-muted-grey">{tf.stackableHint}</span>
            </span>
          </label>

          {formError && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {formError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="mr-2 h-4 w-4" aria-hidden="true" />}
              {saving ? tf.saving : campaign ? tf.save : tf.createButton}
            </Button>
          </div>
        </form>
      </SectionCard>
      <div className="xl:col-span-2">
        <div className="xl:sticky xl:top-6">
          <PreviewCard draft={draft} body={body} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

function ResultsPanel({ campaign, onClose }: { campaign: Campaign; onClose: () => void }) {
  const t = useMessages(rewardsMessages);
  const tr = t.campaigns.res;
  const f = useFormat();
  const { data, error, reload } = useApi<{ results: CampaignResults; campaign: Campaign }>(`/admin/rewards/campaigns/${campaign._id}/results`);
  return (
    <SectionCard
      id="results"
      title={t.campaigns.resultsTitle(campaign.name)}
      actions={
        <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label={t.common.close}>
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      }
    >
      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data ? (
        <ListSkeleton rows={2} />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label={tr.pointsIssued} value={f.number(data.results.pointsIssued)} />
          <StatCard label={tr.nominal} value={f.euro(data.results.nominalValueCents)} hint={tr.nominalHint} />
          <StatCard label={tr.customers} value={f.number(data.results.customers)} />
          <StatCard label={tr.bookings} value={f.number(data.results.bookings)} />
          <StatCard label={tr.entries} value={f.number(data.results.entries)} />
          {data.results.referrals != null && <StatCard label={tr.referrals} value={f.number(data.results.referrals)} />}
          <StatCard label={tr.uses} value={data.campaign.maxUses ? t.campaigns.budgetOf(f.number(data.campaign.uses), f.number(data.campaign.maxUses)) : f.number(data.campaign.uses)} />
          <StatCard
            label={tr.budgetUsed}
            value={data.results.budgetUsedPct == null ? t.campaigns.unlimited : `${f.number(data.results.budgetUsedPct)} %`}
            hint={data.campaign.budgetPoints ? t.campaigns.budgetOf(f.number(data.campaign.issuedPoints), f.number(data.campaign.budgetPoints)) : undefined}
          />
        </div>
      )}
    </SectionCard>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function StatusActions({ c, onChanged, onEdit, onResults }: { c: Campaign; onChanged: () => void; onEdit: () => void; onResults: () => void }) {
  const t = useMessages(rewardsMessages);
  const tc = t.campaigns;
  const errorText = useRewardsErrorText();
  const [dialog, setDialog] = useState<null | 'active' | 'ended'>(null);
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const setStatus = async (status: 'active' | 'paused' | 'ended') => {
    await api.post(`/admin/rewards/campaigns/${c._id}/status`, { status });
    toast.success(tc.statusDone[status]);
    onChanged();
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {(c.status === 'draft' || c.status === 'paused') && (
        <Button type="button" size="sm" onClick={() => setDialog('active')}>
          <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {tc.activate}
        </Button>
      )}
      {c.status === 'active' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await setStatus('paused');
            } catch (e) {
              toast.error(errorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Pause className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
          {tc.pause}
        </Button>
      )}
      {c.status !== 'ended' && (
        <>
          <Button type="button" size="sm" variant="outline" onClick={onEdit}>
            <PencilLine className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {tc.edit}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setDialog('ended')}>
            <Square className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {tc.end}
          </Button>
        </>
      )}
      <Button type="button" size="sm" variant="ghost" onClick={onResults}>
        <BarChart3 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
        {tc.results}
      </Button>

      <ActionDialog
        open={dialog === 'active'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tc.activateTitle}
        description={
          <span className="space-y-1">
            <span className="block">{tc.activateDescription}</span>
            {new Date(c.startAt).getTime() > now && <span className="block text-amber-800">{tc.notYetRunning}</span>}
            {new Date(c.endAt).getTime() < now && <span className="block text-amber-800">{tc.alreadyOver}</span>}
          </span>
        }
        withReason={false}
        confirmStep={false}
        confirmLabel={tc.activate}
        onConfirm={() => setStatus('active')}
      />
      <ActionDialog
        open={dialog === 'ended'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={tc.endTitle}
        description={tc.endDescription}
        withReason={false}
        confirmStep={false}
        destructive
        confirmLabel={tc.end}
        onConfirm={() => setStatus('ended')}
      />
    </div>
  );
}

export default function RewardsCampaignsPage() {
  const t = useMessages(rewardsMessages);
  const tc = t.campaigns;
  const f = useFormat();
  const { locale } = useLocale();
  const { data, error, loading, reload } = useApi<{ campaigns: Campaign[] }>('/admin/rewards/campaigns');
  const [editing, setEditing] = useState<Campaign | 'new' | null>(null);
  const [results, setResults] = useState<Campaign | null>(null);

  useEffect(() => {
    if (editing || results) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [editing, results]);

  const period = (c: Campaign) => `${f.dateTime(c.startAt)} – ${f.dateTime(c.endAt)}`;

  return (
    <>
      <PageHeader
        title={tc.title}
        description={tc.description}
        actions={
          !editing && (
            <Button type="button" onClick={() => setEditing('new')}>
              <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
              {tc.create}
            </Button>
          )
        }
      />

      <div className="space-y-6">
        {editing && (
          <CampaignForm
            key={editing === 'new' ? 'new' : editing._id}
            campaign={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              reload();
            }}
          />
        )}

        {results && <ResultsPanel key={results._id} campaign={results} onClose={() => setResults(null)} />}

        {error && !data ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data ? (
          <ListSkeleton />
        ) : data.campaigns.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title={tc.emptyTitle}
            description={tc.emptyText}
            action={
              !editing && (
                <Button type="button" onClick={() => setEditing('new')}>
                  <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                  {tc.create}
                </Button>
              )
            }
          />
        ) : (
          <SectionCard title={tc.listTitle}>
            <div aria-busy={loading}>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-sm">
                  <caption className="sr-only">{tc.caption}</caption>
                  <thead>
                    <tr className="border-b border-border text-left text-xs font-medium text-muted-grey">
                      <th scope="col" className="px-3 py-2.5">{tc.colName}</th>
                      <th scope="col" className="px-3 py-2.5">{tc.colRule}</th>
                      <th scope="col" className="px-3 py-2.5">{tc.colPeriod}</th>
                      <th scope="col" className="px-3 py-2.5">{tc.colStatus}</th>
                      <th scope="col" className="px-3 py-2.5 text-right">{tc.colIssued}</th>
                      <th scope="col" className="px-3 py-2.5">{tc.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border align-top">
                    {data.campaigns.map((c) => (
                      <tr key={c._id}>
                        <td className="max-w-[220px] px-3 py-3">
                          <p className="font-medium text-charcoal">{c.name}</p>
                          <p className="text-xs text-muted-grey">
                            {t.campaignType[c.type]}
                            {c.stackable ? ` · ${tc.stackable}` : ''}
                          </p>
                        </td>
                        <td className="max-w-[260px] px-3 py-3 text-charcoal">{ruleText(locale, c)}</td>
                        <td className="px-3 py-3 text-xs text-muted-grey">{period(c)}</td>
                        <td className="px-3 py-3">
                          <CampaignStatusPill status={c.status} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                          {c.budgetPoints ? tc.budgetOf(f.number(c.issuedPoints), f.number(c.budgetPoints)) : f.number(c.issuedPoints)}
                        </td>
                        <td className="px-3 py-3">
                          <StatusActions c={c} onChanged={reload} onEdit={() => setEditing(c)} onResults={() => setResults(c)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="space-y-3 lg:hidden">
                {data.campaigns.map((c) => (
                  <li key={c._id} className="rounded-xl border border-border p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-charcoal">{c.name}</p>
                        <p className="text-xs text-muted-grey">{t.campaignType[c.type]}</p>
                      </div>
                      <CampaignStatusPill status={c.status} />
                    </div>
                    <p className="mt-2 text-sm text-charcoal">{ruleText(locale, c)}</p>
                    <p className="mt-1 text-xs text-muted-grey">{period(c)}</p>
                    <p className="mt-1 text-xs text-muted-grey">
                      {tc.colIssued}: {c.budgetPoints ? tc.budgetOf(f.number(c.issuedPoints), f.number(c.budgetPoints)) : f.number(c.issuedPoints)}
                    </p>
                    <div className="mt-3">
                      <StatusActions c={c} onChanged={reload} onEdit={() => setEditing(c)} onResults={() => setResults(c)} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </SectionCard>
        )}
      </div>
    </>
  );
}
