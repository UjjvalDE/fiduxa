'use client';

import { useId, useState } from 'react';
import { Loader2, StickyNote } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/componets/ui/button';
import { Label } from '@/componets/ui/lable';
import { Textarea } from '@/componets/ui/tesxtarea';
import { api } from '@/lib/api';
import { useMessages } from '@/lib/i18n/client';

import rewardsMessages from '../_messages';
import { useRewardsErrorText } from './rewards-ui';

/** Internal admin note (POST { text }) – no balance change, no confirm step */
export function NoteForm({ path, onSaved }: { path: string; onSaved: () => void }) {
  const t = useMessages(rewardsMessages);
  const errorText = useRewardsErrorText();
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (text.trim().length < 2) {
          setError(t.common.noteTooShort);
          return;
        }
        setBusy(true);
        setError(null);
        try {
          await api.post(path, { text: text.trim() });
          setText('');
          toast.success(t.common.added);
          onSaved();
        } catch (err) {
          setError(errorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Label htmlFor={id} className="sr-only">
        {t.common.noteLabel}
      </Label>
      <Textarea id={id} rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t.common.notePlaceholder} disabled={busy} />
      {error && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs tabular-nums text-muted-grey">{text.length}/1000</span>
        <Button type="submit" size="sm" variant="outline" disabled={busy}>
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <StickyNote className="mr-2 h-4 w-4" aria-hidden="true" />}
          {t.common.addNote}
        </Button>
      </div>
    </form>
  );
}
