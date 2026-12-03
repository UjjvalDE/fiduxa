'use client';

import { useLocale } from '@/lib/i18n/client';
import type { Locale } from '@/lib/i18n/config';
import catalogue from '@/lib/i18n/messages/catalogue';
import { cn } from '@/lib/utils';

import { SERVICE_IDS } from '../_types';

export const serviceName = (id: string, locale: Locale) =>
  (catalogue[locale].services as Record<string, { name: string } | undefined>)[id]?.name ?? id;

/** Checkbox list of services (nothing checked = every service) */
export function ServicePicker({
  value,
  onChange,
  disabled,
  legend,
  hint,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  legend: string;
  hint?: string;
}) {
  const { locale } = useLocale();
  // Keep unknown ids that are already stored (e.g. from an older catalogue)
  const ids = Array.from(new Set([...SERVICE_IDS, ...value]));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium leading-none">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {ids.map((id) => {
          const checked = value.includes(id);
          return (
            <label
              key={id}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm',
                checked ? 'border-pine bg-mint/60 text-pine-dark' : 'border-border text-charcoal hover:bg-cream',
                disabled && 'cursor-not-allowed opacity-60'
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked ? [...value, id] : value.filter((v) => v !== id))}
                className="h-4 w-4 accent-[#174D3A]"
              />
              {serviceName(id, locale)}
            </label>
          );
        })}
      </div>
      {hint && <p className="text-xs text-muted-grey">{hint}</p>}
    </fieldset>
  );
}
