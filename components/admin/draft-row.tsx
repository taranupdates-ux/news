import Link from "next/link";
import { Pencil } from "lucide-react";
import { deleteDraft } from "@/app/admin/draft-actions";
import { draftHref } from "@/components/admin/admin-pages";
import { DeleteStory, type DeleteStoryStrings } from "@/components/admin/delete-story";
import { NewsImage } from "@/components/news/client-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/format";
import { LANGUAGE_NAMES } from "@/lib/i18n";
import type { NewsroomDraft } from "@/lib/newsroom/schema";
import { cn } from "@/lib/utils";

interface DraftRowProps {
  draft: NewsroomDraft;
  categoryLabel: string;
  untitled: string;
  deleteStrings: DeleteStoryStrings;
  now: number;
}

/** One unfinished story, with what it has so far. */
export function DraftRow({ draft, categoryLabel, untitled, deleteStrings, now }: DraftRowProps) {
  const title = draft.title || untitled;
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4">
      <NewsImage src={draft.image} alt="" source="Taran Updates" className="aspect-[4/3] w-full shrink-0 rounded-md sm:w-28" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <Badge variant="outline">{categoryLabel}</Badge>
          <span lang={draft.lang}>{LANGUAGE_NAMES[draft.lang].native}</span>
          <span aria-hidden>·</span>
          <span>
            Saved <time dateTime={draft.updatedAt}>{timeAgo(draft.updatedAt, "en", now)}</time>
          </span>
        </div>
        <Link
          href={draftHref(draft.id)}
          lang={draft.title ? draft.lang : undefined}
          className={cn("mt-1 line-clamp-2 block text-base leading-snug font-medium hover:text-primary", !draft.title && "text-muted-foreground italic")}
        >
          {title}
        </Link>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
          <Link href={draftHref(draft.id)}>
            <Pencil aria-hidden />
            Continue
          </Link>
        </Button>
        <DeleteStory id={draft.id} title={title} strings={deleteStrings} action={deleteDraft} />
      </div>
    </li>
  );
}
