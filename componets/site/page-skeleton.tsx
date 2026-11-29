/** Neutral placeholder shown while a page is loading (route loading.tsx files). */
export function PageSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div role="status" aria-busy="true" className={compact ? 'py-2' : 'mx-auto w-full max-w-6xl px-4 py-10 sm:px-6'}>
      <span className="sr-only">Loading…</span>
      <div className="animate-pulse space-y-4">
        <div className="h-8 w-1/3 rounded-lg bg-black/[0.06]" />
        <div className="h-4 w-1/2 rounded bg-black/[0.05]" />
        <div className="grid gap-4 pt-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-black/[0.05]" />
          ))}
        </div>
      </div>
    </div>
  );
}
