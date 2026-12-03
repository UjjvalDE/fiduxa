'use client';

// Rewards settings – the whole "rewards" section is sent with every save
// (PUT /admin/settings { rewards: {...all fields...} }, strict server schema).
import { useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, Info, Loader2, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Input } from '@/componets/ui/input';
import { Label } from '@/componets/ui/lable';
import { Switch } from '@/componets/ui/switch';
import { ApiError, api } from '@/lib/api';
import { useFormat, useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';

import { centsToInput, parseEuroToCents } from '../../_components/labels';
import { DetailSkeleton, ErrorState, PageHeader, SectionCard } from '../../_components/states';
import { useApi } from '../../_components/use-api';
import { useRewardsErrorText } from '../_components/rewards-ui';
import { ServicePicker } from '../_components/service-picker';
import rewardsMessages from '../_messages';
import type { RewardsSettings } from '../_types';

type Draft = {
  enabled: boolean;
  referralsEnabled: boolean;
  redemptionEnabled: boolean;
  pointsPerEuro: string;
  pointValueCents: string;
  minRedeemPoints: string;
  maxRedeemPct: string;
  validityMonths: string;
  minEligibleSpend: string;
  eligibleServices: string[];
  referrerPoints: string;
  friendPoints: string;
  attributionDays: string;
  maxReferralsPerCustomer: string;
  maxPointsPerCustomerPerYear: string;
  expiryReminderDays: string;
  referralsPerDayReview: string;
  termsUrl: string;
};

const DEFAULTS: RewardsSettings = {
  enabled: false,
  referralsEnabled: false,
  redemptionEnabled: false,
  pointsPerEuro: 1,
  pointValueCents: 5,
  minRedeemPoints: 100,
  maxRedeemPct: 20,
  validityMonths: 12,
  minEligibleSpendCents: 0,
  eligibleServices: [],
  referrerPoints: 200,
  friendPoints: 100,
  attributionDays: 30,
  maxReferralsPerCustomer: 50,
  maxPointsPerCustomerPerYear: 0,
  expiryReminderDays: [30, 7, 0],
  referralsPerDayReview: 5,
  termsUrl: '',
};

const toDraft = (s: RewardsSettings, decimalComma: boolean): Draft => ({
  enabled: s.enabled,
  referralsEnabled: s.referralsEnabled,
  redemptionEnabled: s.redemptionEnabled,
  pointsPerEuro: decimalComma ? String(s.pointsPerEuro).replace('.', ',') : String(s.pointsPerEuro),
  pointValueCents: String(s.pointValueCents),
  minRedeemPoints: String(s.minRedeemPoints),
  maxRedeemPct: String(s.maxRedeemPct),
  validityMonths: String(s.validityMonths),
  minEligibleSpend: s.minEligibleSpendCents ? centsToInput(s.minEligibleSpendCents) : '0',
  eligibleServices: [...(s.eligibleServices ?? [])],
  referrerPoints: String(s.referrerPoints),
  friendPoints: String(s.friendPoints),
  attributionDays: String(s.attributionDays),
  maxReferralsPerCustomer: String(s.maxReferralsPerCustomer),
  maxPointsPerCustomerPerYear: String(s.maxPointsPerCustomerPerYear),
  expiryReminderDays: (s.expiryReminderDays ?? []).join(', '),
  referralsPerDayReview: String(s.referralsPerDayReview),
  termsUrl: s.termsUrl ?? '',
});

/** Server field order – used to compare the draft with the saved value */
const normalize = (s: RewardsSettings): RewardsSettings => ({
  enabled: s.enabled,
  referralsEnabled: s.referralsEnabled,
  redemptionEnabled: s.redemptionEnabled,
  pointsPerEuro: s.pointsPerEuro,
  pointValueCents: s.pointValueCents,
  minRedeemPoints: s.minRedeemPoints,
  maxRedeemPct: s.maxRedeemPct,
  validityMonths: s.validityMonths,
  minEligibleSpendCents: s.minEligibleSpendCents,
  eligibleServices: [...(s.eligibleServices ?? [])],
  referrerPoints: s.referrerPoints,
  friendPoints: s.friendPoints,
  attributionDays: s.attributionDays,
  maxReferralsPerCustomer: s.maxReferralsPerCustomer,
  maxPointsPerCustomerPerYear: s.maxPointsPerCustomerPerYear,
  expiryReminderDays: [...(s.expiryReminderDays ?? [])],
  referralsPerDayReview: s.referralsPerDayReview,
  termsUrl: s.termsUrl ?? '',
});

function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => React.ReactNode;
}) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-grey">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function SwitchRow({ label, hint, checked, onChange, disabled, warn }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; warn?: string }) {
  const id = useId();
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium text-charcoal">
          {label}
        </Label>
        <p id={`${id}-hint`} className="text-xs text-muted-grey">
          {hint}
        </p>
        {warn && <p className="mt-1 text-xs font-medium text-amber-800">{warn}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-describedby={`${id}-hint`} />
    </li>
  );
}

function SettingsForm({ saved, onSaved }: { saved: RewardsSettings; onSaved: (s: RewardsSettings) => void }) {
  const t = useMessages(rewardsMessages);
  const ts = t.settings;
  const f = useFormat();
  const errorText = useRewardsErrorText();
  const decimalComma = f.locale !== 'en';
  const savedKey = JSON.stringify(normalize(saved));
  const [draft, setDraft] = useState<Draft>(() => toDraft(saved, decimalComma));
  const [showErrors, setShowErrors] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(toDraft(saved, decimalComma));
    setShowErrors(false);
    setServerErrors({});
    setFormError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  const build = useMemo(() => {
    const errors: Record<string, string> = {};
    const num = (key: string, raw: string, min: number, max: number, integer = true) => {
      const v = raw.trim().replace(/\s/g, '').replace(',', '.');
      if (!/^\d+(\.\d+)?$/.test(v)) {
        errors[key] = ts.invalidNumber;
        return 0;
      }
      const n = Number(v);
      if (integer && !Number.isInteger(n)) {
        errors[key] = ts.integerOnly;
        return 0;
      }
      if (n < min || n > max) {
        errors[key] = ts.rangeError(f.number(min), f.number(max));
        return 0;
      }
      return n;
    };
    const pointsPerEuro = num('pointsPerEuro', draft.pointsPerEuro, 0, 20, false);
    const pointValueCents = num('pointValueCents', draft.pointValueCents, 1, 100);
    const minRedeemPoints = num('minRedeemPoints', draft.minRedeemPoints, 1, 100000);
    const maxRedeemPct = num('maxRedeemPct', draft.maxRedeemPct, 1, 100);
    const validityMonths = num('validityMonths', draft.validityMonths, 1, 60);
    const referrerPoints = num('referrerPoints', draft.referrerPoints, 0, 100000);
    const friendPoints = num('friendPoints', draft.friendPoints, 0, 100000);
    const attributionDays = num('attributionDays', draft.attributionDays, 1, 365);
    const maxReferralsPerCustomer = num('maxReferralsPerCustomer', draft.maxReferralsPerCustomer, 0, 10000);
    const maxPointsPerCustomerPerYear = num('maxPointsPerCustomerPerYear', draft.maxPointsPerCustomerPerYear, 0, 10_000_000);
    const referralsPerDayReview = num('referralsPerDayReview', draft.referralsPerDayReview, 1, 1000);
    let minEligibleSpendCents = 0;
    const spend = draft.minEligibleSpend.trim() === '' ? 0 : parseEuroToCents(draft.minEligibleSpend);
    if (spend == null || spend > 1_000_000) errors.minEligibleSpendCents = ts.rangeError(f.euro(0), f.euro(1_000_000));
    else minEligibleSpendCents = spend;
    const parts = draft.expiryReminderDays.split(/[\s,;]+/).filter(Boolean);
    let expiryReminderDays: number[] = [];
    if (parts.length > 5 || parts.some((p) => !/^\d+$/.test(p) || Number(p) > 90)) errors.expiryReminderDays = ts.reminderInvalid;
    else expiryReminderDays = Array.from(new Set(parts.map(Number))).sort((a, b) => b - a);
    const termsUrl = draft.termsUrl.trim();
    if (termsUrl) {
      let ok = termsUrl.length <= 300;
      try {
        const u = new URL(termsUrl);
        ok = ok && (u.protocol === 'https:' || u.protocol === 'http:');
      } catch {
        ok = false;
      }
      if (!ok) errors.termsUrl = ts.termsUrlInvalid;
    }
    if (Object.keys(errors).length) return { errors, value: null as RewardsSettings | null };
    const value: RewardsSettings = {
      enabled: draft.enabled,
      referralsEnabled: draft.referralsEnabled,
      redemptionEnabled: draft.redemptionEnabled,
      pointsPerEuro,
      pointValueCents,
      minRedeemPoints,
      maxRedeemPct,
      validityMonths,
      minEligibleSpendCents,
      eligibleServices: draft.eligibleServices,
      referrerPoints,
      friendPoints,
      attributionDays,
      maxReferralsPerCustomer,
      maxPointsPerCustomerPerYear,
      expiryReminderDays,
      referralsPerDayReview,
      termsUrl,
    };
    return { errors, value };
  }, [draft, ts, f]);

  const dirty = !build.value || JSON.stringify(normalize(build.value)) !== savedKey;
  const err = (k: string) => serverErrors[k] ?? (showErrors ? build.errors[k] : undefined);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const sw = (k: 'enabled' | 'referralsEnabled' | 'redemptionEnabled') => (v: boolean) => setDraft((d) => ({ ...d, [k]: v }));

  const submit = async () => {
    if (saving) return;
    setShowErrors(true);
    setServerErrors({});
    if (!build.value) {
      setFormError(ts.fixErrors);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const res = await api.put<{ settings: { rewards?: RewardsSettings } }>('/admin/settings', { rewards: build.value });
      toast.success(ts.saved);
      onSaved(res.settings.rewards ?? build.value);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && Array.isArray(e.details)) {
        const fe: Record<string, string> = {};
        e.details.forEach((d) => {
          if (d.field.startsWith('rewards.')) fe[d.field.slice(8).split('.')[0]] = ts.invalidValue;
        });
        setServerErrors(fe);
        setFormError(ts.fixErrors);
      } else setFormError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  // Live examples
  const v = build.value;
  const exampleCents = 10000;
  const examplePoints = v ? Math.floor((exampleCents / 100) * v.pointsPerEuro) : null;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="space-y-6 pb-24"
    >
      <p className="flex gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {ts.futureNote}
      </p>

      <SectionCard id="schalter" title={ts.groups.switches}>
        <ul className="divide-y divide-border rounded-xl border border-border">
          <SwitchRow label={ts.enabled} hint={ts.enabledHint} checked={draft.enabled} onChange={sw('enabled')} disabled={saving} warn={saved.enabled && !draft.enabled ? ts.turnOffWarning : undefined} />
          <SwitchRow
            label={ts.referralsEnabled}
            hint={ts.referralsEnabledHint}
            checked={draft.referralsEnabled}
            onChange={sw('referralsEnabled')}
            disabled={saving}
            warn={saved.referralsEnabled && !draft.referralsEnabled ? ts.turnOffWarning : undefined}
          />
          <SwitchRow
            label={ts.redemptionEnabled}
            hint={ts.redemptionEnabledHint}
            checked={draft.redemptionEnabled}
            onChange={sw('redemptionEnabled')}
            disabled={saving}
            warn={saved.redemptionEnabled && !draft.redemptionEnabled ? ts.turnOffWarning : undefined}
          />
        </ul>
      </SectionCard>

      <SectionCard id="sammeln" title={ts.groups.earning}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={ts.pointsPerEuro} hint={ts.pointsPerEuroHint} error={err('pointsPerEuro')}>
            {(p) => <Input {...p} inputMode="decimal" value={draft.pointsPerEuro} onChange={set('pointsPerEuro')} disabled={saving} />}
          </Field>
          <Field label={ts.pointValueCents} hint={ts.pointValueCentsHint} error={err('pointValueCents')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.pointValueCents} onChange={set('pointValueCents')} disabled={saving} />}
          </Field>
          <Field label={ts.minEligibleSpend} hint={ts.minEligibleSpendHint} error={err('minEligibleSpendCents')}>
            {(p) => <Input {...p} inputMode="decimal" value={draft.minEligibleSpend} onChange={set('minEligibleSpend')} disabled={saving} />}
          </Field>
          <Field label={ts.maxPerYear} hint={ts.maxPerYearHint} error={err('maxPointsPerCustomerPerYear')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.maxPointsPerCustomerPerYear} onChange={set('maxPointsPerCustomerPerYear')} disabled={saving} />}
          </Field>
        </div>
        <div className="mt-4">
          <ServicePicker
            legend={ts.eligibleServices}
            hint={ts.eligibleServicesHint}
            value={draft.eligibleServices}
            disabled={saving}
            onChange={(next) => setDraft((d) => ({ ...d, eligibleServices: next }))}
          />
        </div>
        {v && examplePoints != null && (
          <p className="mt-4 rounded-xl bg-cream px-3 py-2 text-sm text-charcoal">{ts.example(f.euro(exampleCents), f.number(examplePoints), f.euro(examplePoints * v.pointValueCents))}</p>
        )}
      </SectionCard>

      <SectionCard id="einloesen" title={ts.groups.redeeming}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={ts.minRedeemPoints} hint={ts.minRedeemPointsHint} error={err('minRedeemPoints')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.minRedeemPoints} onChange={set('minRedeemPoints')} disabled={saving} />}
          </Field>
          <Field label={ts.maxRedeemPct} hint={ts.maxRedeemPctHint} error={err('maxRedeemPct')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.maxRedeemPct} onChange={set('maxRedeemPct')} disabled={saving} />}
          </Field>
        </div>
        {v && <p className="mt-4 rounded-xl bg-cream px-3 py-2 text-sm text-charcoal">{ts.redeemExample(f.number(v.minRedeemPoints), f.euro(v.minRedeemPoints * v.pointValueCents))}</p>}
      </SectionCard>

      <SectionCard id="gueltigkeit" title={ts.groups.validity}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={ts.validityMonths} hint={ts.validityMonthsHint} error={err('validityMonths')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.validityMonths} onChange={set('validityMonths')} disabled={saving} />}
          </Field>
          <Field label={ts.reminderDays} hint={ts.reminderDaysHint} error={err('expiryReminderDays')}>
            {(p) => <Input {...p} value={draft.expiryReminderDays} onChange={set('expiryReminderDays')} disabled={saving} placeholder="30, 7, 0" />}
          </Field>
        </div>
      </SectionCard>

      <SectionCard id="empfehlungen" title={ts.groups.referrals}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={ts.referrerPoints} hint={ts.referrerPointsHint} error={err('referrerPoints')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.referrerPoints} onChange={set('referrerPoints')} disabled={saving} />}
          </Field>
          <Field label={ts.friendPoints} hint={ts.friendPointsHint} error={err('friendPoints')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.friendPoints} onChange={set('friendPoints')} disabled={saving} />}
          </Field>
          <Field label={ts.attributionDays} hint={ts.attributionDaysHint} error={err('attributionDays')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.attributionDays} onChange={set('attributionDays')} disabled={saving} />}
          </Field>
          <Field label={ts.maxReferrals} hint={ts.maxReferralsHint} error={err('maxReferralsPerCustomer')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.maxReferralsPerCustomer} onChange={set('maxReferralsPerCustomer')} disabled={saving} />}
          </Field>
        </div>
      </SectionCard>

      <SectionCard id="betrugsschutz" title={ts.groups.fraud}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={ts.referralsPerDayReview} hint={ts.referralsPerDayReviewHint} error={err('referralsPerDayReview')}>
            {(p) => <Input {...p} inputMode="numeric" value={draft.referralsPerDayReview} onChange={set('referralsPerDayReview')} disabled={saving} />}
          </Field>
        </div>
      </SectionCard>

      <SectionCard id="bedingungen" title={ts.groups.terms}>
        <Field label={ts.termsUrl} hint={ts.termsUrlHint} error={err('termsUrl')}>
          {(p) => <Input {...p} type="url" inputMode="url" value={draft.termsUrl} onChange={set('termsUrl')} disabled={saving} placeholder="https://" />}
        </Field>
      </SectionCard>

      <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:mx-0 lg:rounded-2xl lg:border">
        {formError && (
          <p role="alert" className="mb-2 flex gap-2 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {formError}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-amber-800">{dirty ? ts.unsaved : ''}</span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={!dirty || saving}
              onClick={() => {
                setDraft(toDraft(saved, decimalComma));
                setShowErrors(false);
                setServerErrors({});
                setFormError(null);
              }}
            >
              <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
              {ts.discard}
            </Button>
            <Button type="submit" disabled={!dirty || saving}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="mr-2 h-4 w-4" aria-hidden="true" />}
              {saving ? ts.saving : ts.save}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

export default function RewardsSettingsPage() {
  const t = useMessages(rewardsMessages);
  const { data, error, reload, setData } = useApi<{ settings: { rewards?: RewardsSettings } }>('/admin/settings');
  const saved = data ? { ...DEFAULTS, ...(data.settings.rewards ?? {}) } : null;

  return (
    <>
      <PageHeader title={t.settings.title} description={t.settings.description} />
      {error && !data ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !saved ? (
        <DetailSkeleton />
      ) : (
        <SettingsForm saved={saved} onSaved={(rewards) => setData((d) => (d ? { ...d, settings: { ...d.settings, rewards } } : d))} />
      )}
    </>
  );
}
