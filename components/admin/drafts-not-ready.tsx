/** Shown when the database has no up-to-date drafts table yet. */
export function DraftsNotReady() {
  return (
    <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
      The database needs an update before drafts work. Run <code>pnpm db:setup</code> once, then reload this page.
    </p>
  );
}
