'use client';

// Address field with suggestions from the official Berlin address register
// (GET /addresses/suggest). Spelling-tolerant, asks for the house number,
// and flags an address that lies in another postcode than the booking's.
import { useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, LoaderCircle, MapPin } from 'lucide-react';

import { Input } from '@/componets/ui/input';
import { api } from '@/lib/api';
import { useMessages } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import messages from './address-messages';

export interface AddressSuggestion {
  type: 'address' | 'street';
  label: string;
  street: string;
  address?: string;
  houseNumber?: string;
  postcode?: string;
  district?: string;
  postcodes?: string[];
}
interface SuggestResponse {
  suggestions: AddressSuggestion[];
  needsNumber: boolean;
  corrected: boolean;
  numberNotFound?: boolean;
}

interface Props extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onValueChange: (value: string) => void;
  /** Postcode of the booking – suggestions there rank first, others are flagged */
  postcode?: string;
  /** Offered when the picked address has another postcode */
  onPostcodeAdopt?: (postcode: string) => void;
  inputClassName?: string;
}

export function AddressInput({ value, onValueChange, postcode, onPostcodeAdopt, inputClassName, id, ...rest }: Props) {
  const t = useMessages(messages);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<SuggestResponse | null>(null);
  const [picked, setPicked] = useState<AddressSuggestion | null>(null);
  const [typedNumber, setTypedNumber] = useState('');
  const skipNext = useRef(false);

  // Debounced lookup while typing
  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = value.trim();
    if (q.length < 3) {
      setData(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.get<SuggestResponse>(
          `/addresses/suggest?q=${encodeURIComponent(q)}${postcode ? `&postcode=${postcode}` : ''}`,
          { signal: ctrl.signal }
        );
        setData(res);
        setActive(-1);
        setTypedNumber(q.match(/(\d{1,4}\s*[a-zA-Z]?)\s*$/)?.[1] ?? '');
      } catch {
        /* suggestions are optional – typing still works */
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [value, postcode]);

  const items = data?.suggestions ?? [];
  const choose = (s: AddressSuggestion) => {
    if (s.type === 'street') {
      // Street only → keep typing the house number
      onValueChange(`${s.street} `);
      setPicked(null);
      setOpen(true);
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    skipNext.current = true;
    onValueChange(s.address ?? s.label);
    setPicked(s);
    setOpen(false);
    setData(null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      choose(items[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const stillPicked = picked && (picked.address ?? '') === value.trim();
  const otherPostcode = stillPicked && postcode && picked?.postcode && picked.postcode !== postcode ? picked.postcode : null;
  const showList = open && items.length > 0;
  const status =
    data && !showList && value.trim().length >= 3 && !stillPicked
      ? data.numberNotFound
        ? t.numberNotFound(typedNumber)
        : data.needsNumber
          ? t.addNumber
          : items.length === 0
            ? t.noMatch
            : null
      : null;

  return (
    <div className="relative">
      <Input
        {...rest}
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        // Chrome ignores "off" on address fields and lays its own address popup over our
        // suggestions; an unknown token switches that off (same for password managers)
        autoComplete="fiduxa-berlin-address"
        data-lpignore="true"
        data-1p-ignore="true"
        data-form-type="other"
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          setPicked(null);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
        className={cn(inputClassName, 'pr-9')}
      />
      <span className="pointer-events-none absolute right-3 top-3 text-muted-grey" aria-hidden="true">
        {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : stillPicked ? <CheckCircle2 className="h-4 w-4 text-pine" /> : <MapPin className="h-4 w-4" />}
      </span>

      {showList && (
        <ul id={listId} role="listbox" aria-label={t.listLabel} className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-border bg-white py-1 shadow-lg">
          {data?.corrected && <li className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-grey" role="presentation">{t.didYouMean}</li>}
          {data?.needsNumber && <li className="px-3 pb-1 pt-2 text-xs text-muted-grey" role="presentation">{t.pickStreet}</li>}
          {items.map((s, i) => (
            <li
              key={`${s.label}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn('flex cursor-pointer items-start gap-2 px-3 py-2 text-sm', i === active ? 'bg-mint' : 'hover:bg-cream')}
            >
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-pine" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-medium text-pine-dark">{s.type === 'address' ? s.address : s.street}</span>
                <span className="block text-xs text-muted-grey">
                  {s.type === 'address' ? `${s.postcode} Berlin${s.district ? ` · ${s.district}` : ''}` : t.inPostcodes((s.postcodes ?? []).join(', '))}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {stillPicked && !otherPostcode && (
        <p className="mt-1 flex items-center gap-1 text-xs text-pine">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          {t.verified}
          {picked?.district ? ` · ${picked.postcode} ${picked.district}` : ''}
        </p>
      )}
      {otherPostcode && (
        <p role="alert" className="mt-1 text-sm text-amber-800">
          {t.otherPostcode(otherPostcode, postcode ?? '')}{' '}
          {onPostcodeAdopt && (
            <button type="button" className="text-link font-semibold" onClick={() => onPostcodeAdopt(otherPostcode)}>
              {t.usePostcode(otherPostcode)}
            </button>
          )}
        </p>
      )}
      {status && <p className="mt-1 text-xs text-amber-800">{status}</p>}
    </div>
  );
}
