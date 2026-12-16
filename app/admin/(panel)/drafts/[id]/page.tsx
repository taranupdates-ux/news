import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DraftsNotReady } from "@/components/admin/drafts-not-ready";
import { LoadError } from "@/components/admin/load-error";
import { PublishForm } from "@/components/admin/publish-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { categoryLabels } from "@/lib/admin/dashboard";
import { requireAdmin } from "@/lib/admin/guard";
import { loadDraft } from "@/lib/admin/load";
import { getDictionary } from "@/lib/i18n";
import { POST_ID } from "@/lib/newsroom/schema";
import { getNewsroomStrings } from "@/lib/newsroom/strings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Edit draft" };

export default async function DraftPage({ params }: PageProps<"/admin/drafts/[id]">) {
  await requireAdmin();
  const { id } = await params;
  if (!POST_ID.test(id)) notFound();
  const loaded = await loadDraft(id);
  if (loaded === null) return <LoadError />;
  if (loaded === "notReady") return <DraftsNotReady />;
  const { draft } = loaded;
  const strings = getNewsroomStrings("en");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">{draft ? strings.draftEditTitle : strings.publish}</CardTitle>
        <CardDescription>{draft ? strings.draftEditIntro : strings.intro}</CardDescription>
      </CardHeader>
      <CardContent>
        {/* Publishing removes the draft and then refreshes this page. The form stays, without the draft, to show that the story is live. */}
        <PublishForm
          draft={draft ?? undefined}
          draftGone={!draft}
          strings={strings}
          categoryLabels={categoryLabels()}
          siteName={getDictionary("en").site.name}
        />
      </CardContent>
    </Card>
  );
}
