// Shown while a page's data streams in (first load and navigations between
// tabs). The skeleton alone read as "blank" on a cold load, so it also shows
// the same "Cargando…" toast the filters use, visible from the first paint.
export default function Loading() {
  return (
    <>
      <div className="glass-card animate-pulse" aria-hidden>
        <div className="h-3 w-24 rounded-full bg-[rgba(32,30,29,.12)]" />
        <div className="mt-4 h-8 w-40 rounded-lg bg-[rgba(32,30,29,.12)]" />
        <div className="mt-6 h-24 w-full rounded-xl bg-[rgba(32,30,29,.08)]" />
        <div className="mt-3 h-24 w-full rounded-xl bg-[rgba(32,30,29,.08)]" />
      </div>
      <div className="filter-loading-toast" data-visible="true" role="status" aria-live="polite">
        <span className="filter-loading-spinner" aria-hidden />
        Cargando…
      </div>
    </>
  );
}
