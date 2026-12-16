import type { Metadata } from "next";
import Link from "next/link";
import type { DeleteStoryStrings } from "@/components/admin/delete-story";
import { DraftRow } from "@/components/admin/draft-row";
import { DraftsNotReady } from "@/components/admin/drafts-not-ready";
import { LoadError } from "@/components/admin/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { categoryLabels } from "@/lib/admin/dashboard";
import { requireAdmin } from "@/lib/admin/guard";
import { loadDrafts } from "@/lib/admin/load";
import { getNewsroomStrings } from "@/lib/newsroom/strings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Drafts" };

export default async function DraftsPage() {
  await requireAdmin();
  const loaded = await loadDrafts();
  if (loaded === null) return <LoadError />;
  if (loaded === "notReady") return <DraftsNotReady />;

  const { drafts, now } = loaded;
  const labels = categoryLabels();
  const strings = getNewsroomStrings("en");
  const deleteStrings: DeleteStoryStrings = {
    delete: strings.delete,
    deleteTitle: strings.deleteDraftTitle,
    deleteDescription: strings.deleteDraftDescription,
    cancel: strings.cancel,
    deleting: strings.deleting,
    deleteFailed: strings.deleteDraftFailed,
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{strings.drafts}</CardTitle>
        <CardDescription>{strings.draftsIntro}</CardDescription>
      </CardHeader>
      <CardContent>
        {drafts.length ? (
          <ul className="divide-y overflow-hidden rounded-lg border">
            {drafts.map((draft) => (
              <DraftRow
                key={draft.id}
                draft={draft}
                categoryLabel={draft.category ? labels[draft.category] : "No section yet"}
                untitled={strings.untitled}
                deleteStrings={deleteStrings}
                now={now}
              />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center">
            <p className="text-sm text-muted-foreground">{strings.noDrafts}</p>
            <Button asChild size="sm">
              <Link href="/admin/publish">Write a story</Link>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
