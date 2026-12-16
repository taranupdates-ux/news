import type { ReactNode } from "react";
import { NewsImage, TimeAgo } from "@/components/news/client-bits";
import { formatDate } from "@/lib/format";
import { fill, type Dictionary, type Locale } from "@/lib/i18n";
import type { BodyBlock } from "@/lib/newsroom/body";
import type { Article } from "@/lib/types";

/** The parts of a story page. Shared by the reader site and the dashboard's preview, so the two always match. */

interface StoryPartProps {
  article: Pick<Article, "title" | "image" | "source" | "author" | "publishedAt">;
  lang: Locale;
  dict: Dictionary;
}

/** "The Indian Express" → "IE", "BBC Punjabi" → "BP". */
function initials(source: string): string {
  const words = source.split(/\s+/).filter((w) => w && w.toLowerCase() !== "the");
  return words
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();
}

interface StoryHeaderProps extends StoryPartProps {
  /** The section label above the headline. */
  kicker: ReactNode;
  standfirst: string | null;
  children?: ReactNode;
}

export function StoryHeader({ article, lang, dict, kicker, standfirst, children }: StoryHeaderProps) {
  return (
    <header className="mt-8">
      {kicker}
      <h1 className="headline-tight mt-3 text-[2.1rem] leading-[1.05] sm:text-5xl lg:text-[3.6rem]">{article.title}</h1>
      {standfirst ? <p className="mt-5 max-w-[60ch] font-body text-xl leading-relaxed text-ink/80 sm:text-[1.4rem]">{standfirst}</p> : null}

      <div className="mt-6 border-y border-rule py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-ink text-lg font-semibold text-mustard" aria-hidden>
            {initials(article.source)}
          </span>
          <div className="text-sm leading-snug">
            <p className="font-semibold text-ink">
              {article.source}
              {article.author ? <span className="font-normal text-slate"> / {article.author}</span> : null}
            </p>
            <p className="text-slate">
              {dict.ui.published} <time dateTime={article.publishedAt}>{formatDate(article.publishedAt, lang, true)}</time>
              <span className="ml-2">(<TimeAgo iso={article.publishedAt} lang={lang} />)</span>
            </p>
          </div>
        </div>
      </div>
      {children}
    </header>
  );
}

export function StoryPhoto({ article, dict }: Pick<StoryPartProps, "article" | "dict">) {
  if (!article.image) return null;
  return (
    <figure className="mt-8">
      <NewsImage src={article.image} alt={article.title} source={article.source} priority className="aspect-[16/9] rounded-[3px]" />
      <figcaption className="mt-2 text-sm text-slate">{fill(dict.ui.imageCredit, { source: article.source })}</figcaption>
    </figure>
  );
}

const DROP_CAP =
  "first-letter:float-left first-letter:mr-2 first-letter:font-display first-letter:text-[3.4em] first-letter:font-bold first-letter:leading-[0.85] first-letter:text-crimson";

/** Paragraphs, with any photos between them shown whole and at their own shape. */
export function StoryBody({ blocks, lang }: { blocks: readonly BodyBlock[]; lang: Locale }) {
  return (
    <div className="prose-news mt-8 max-w-[66ch] space-y-5 text-ink/90">
      {blocks.map((block, i) =>
        block.type === "photo" ? (
          <figure key={i} className="py-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- our own upload route, served unoptimised like every photo here */}
            <img src={block.src} alt={block.caption} loading="lazy" decoding="async" className="mx-auto h-auto max-h-[85vh] max-w-full rounded-[3px]" />
            {block.caption ? <figcaption className="mt-2 font-display text-sm leading-snug text-slate">{block.caption}</figcaption> : null}
          </figure>
        ) : (
          <p key={i} className={i === 0 && lang === "en" ? DROP_CAP : undefined}>
            {block.text}
          </p>
        ),
      )}
    </div>
  );
}
