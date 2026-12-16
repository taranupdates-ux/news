import Link from "next/link";
import { LANGUAGE_NAMES } from "@/lib/i18n";
import type { EditionMeta } from "@/lib/newsroom/form-state";
import type { NewsroomStrings } from "@/lib/newsroom/strings";

/** The title and description each edition hands to search engines and social apps, like a search result. */
export function EditionMetas({ metas, strings }: { metas: EditionMeta[]; strings: NewsroomStrings }) {
  return (
    <section aria-labelledby="edition-metas" className="mt-5 border-t border-emerald-500/20 pt-4">
      <h2 id="edition-metas" className="text-sm font-semibold text-white">
        {strings.metasTitle}
      </h2>
      <p className="text-xs text-neutral-400">{strings.metasNote}</p>
      <ul className="mt-3 grid gap-3 lg:grid-cols-3">
        {metas.map((meta) => (
          <li key={meta.lang} lang={meta.lang} className="rounded-lg border border-white/10 bg-neutral-950/70 p-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-neutral-200">{LANGUAGE_NAMES[meta.lang].native}</span>
              <span className="flex gap-1">
                {meta.custom ? <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-300">{strings.metaCustom}</span> : null}
                {meta.original ? <span className="rounded bg-white/10 px-1.5 py-0.5 text-neutral-300">{strings.metaOriginal}</span> : null}
              </span>
            </div>
            <Link href={meta.path} target="_blank" className="mt-2 block truncate text-xs text-emerald-300 hover:underline" dir="ltr">
              {decodeURI(meta.path)}
            </Link>
            <p className="mt-1 line-clamp-2 font-medium leading-snug text-sky-300">{meta.title}</p>
            <p className="mt-1 line-clamp-3 text-sm leading-relaxed text-neutral-400">{meta.description}</p>
            {meta.translated ? null : (
              <p lang="en" className="mt-2 text-xs text-amber-300">
                {strings.metaPending}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
