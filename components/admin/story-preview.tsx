"use client";

import { Dialog } from "radix-ui";
import { StoryBody, StoryHeader, StoryPhoto } from "@/components/news/story-view";
import { Button } from "@/components/ui/button";
import { getDictionary, type Category, type Locale } from "@/lib/i18n";
import { parseBody } from "@/lib/newsroom/body";
import type { NewsroomStrings } from "@/lib/newsroom/strings";
import { scriptLanguage } from "@/lib/script";

export interface PreviewStory {
  lang: Locale;
  category: Category | null;
  title: string;
  summary: string;
  body: string;
  author: string;
  image: string | null;
  /** When the story was published, or now for one that isn't yet. */
  publishedAt: string;
}

interface StoryPreviewProps {
  /** The story as it stands in the form, or null while the preview is closed. */
  story: PreviewStory | null;
  onClose: () => void;
  onPublish: () => void;
  publishLabel: string;
  note: string;
  disabled: boolean;
  strings: NewsroomStrings;
}

/** The whole story page as readers will see it, before anything is saved. */
export function StoryPreview({ story, onClose, onPublish, publishLabel, note, disabled, strings }: StoryPreviewProps) {
  return (
    <Dialog.Root open={story !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <Dialog.Portal>
        <Dialog.Content className="fixed inset-0 z-50 flex flex-col bg-background outline-none">
          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="font-semibold">{strings.previewTitle}</Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground">{note}</Dialog.Description>
            </div>
            <div className="flex gap-2">
              <Dialog.Close asChild>
                <Button variant="outline" size="sm">
                  {strings.previewClose}
                </Button>
              </Dialog.Close>
              <Button size="sm" onClick={onPublish} disabled={disabled}>
                {publishLabel}
              </Button>
            </div>
          </div>
          {story ? <PreviewPage story={story} strings={strings} /> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function PreviewPage({ story, strings }: { story: PreviewStory; strings: NewsroomStrings }) {
  // As on the site, the script of the headline decides the edition.
  const lang = scriptLanguage(story.title) ?? story.lang;
  const dict = getDictionary(lang);
  const article = { ...story, title: story.title.trim() || strings.previewEmpty, source: dict.site.name, author: story.author.trim() || null };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" tabIndex={0} role="region" aria-label={strings.previewTitle}>
      <div lang={lang} className="site-preview min-h-full bg-paper text-ink">
        <article className="mx-auto max-w-[56rem] px-4 pt-2 pb-16 sm:px-6">
          <StoryHeader
            article={article}
            lang={lang}
            dict={dict}
            standfirst={story.summary.trim() || null}
            // Plain text, not the site's link: leaving the page would lose what was typed.
            kicker={
              <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold tracking-wide text-crimson">
                <span aria-hidden className="h-3 w-[3px] rounded-full bg-crimson" />
                {story.category ? dict.categories[story.category].label : strings.chooseSection}
              </span>
            }
          />
          <StoryPhoto article={article} dict={dict} />
          <StoryBody blocks={parseBody(story.body)} lang={lang} />
        </article>
      </div>
    </div>
  );
}
