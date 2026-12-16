"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { DeleteResult } from "@/app/admin/actions";
import { LOGIN_PAGE } from "@/lib/admin/guard";
import { currentAdmin } from "@/lib/admin/session";
import { needsSetup } from "@/lib/db-errors";
import { storyPhotos } from "@/lib/newsroom/body";
import { getDraft, putDraft, removeDraft } from "@/lib/newsroom/draft-store";
import { choosePhoto, droppedPhotos, readDraftForm, readPhoto, text } from "@/lib/newsroom/form";
import type { PhotoResult, PublishState } from "@/lib/newsroom/form-state";
import { POST_ID } from "@/lib/newsroom/schema";
import { discardPhotos, saveUpload } from "@/lib/newsroom/store";

/**
 * Unfinished stories, and photos added inside a story. Nothing here reaches the
 * reader site, so only the dashboard's own pages are refreshed.
 */

function refreshDashboard(): void {
  revalidatePath("/admin", "layout");
}

/** Save the form as it stands. The first save makes a draft; later ones, which send its id, update it. */
export async function saveDraft(prev: PublishState, formData: FormData): Promise<PublishState> {
  const version = prev.version;
  if (!(await currentAdmin())) return { status: "error", version, message: "signedOut", fields: {} };
  const id = text(formData, "draftId") || null;
  if (id && !POST_ID.test(id)) return { status: "error", version, message: "draftGone", fields: {} };

  const form = await readDraftForm(formData);
  if (!form.ok) return { status: "error", version, message: "draftInvalid", fields: form.fields };
  if (!form.data.title && !form.data.summary && !form.data.body) return { status: "error", version, message: "draftEmpty", fields: {} };

  let upload: string | null = null;
  try {
    const current = id ? await getDraft(id) : null;
    upload = form.photo ? await saveUpload(form.photo) : null;
    const draft = await putDraft(id, form.data, choosePhoto(formData, upload, form.data.imageUrl, current?.image ?? null));
    // Saved: the draft now uses the upload, so a later error must not delete it.
    upload = null;
    if (current) await discardPhotos(droppedPhotos(storyPhotos(current), storyPhotos(draft)));
    refreshDashboard();
    return { status: "draftSaved", version, draft };
  } catch (error: unknown) {
    console.error("[admin] saving draft failed", error);
    await discardPhotos([upload]);
    return { status: "error", version, message: needsSetup(error) ? "notReady" : "saveFailed", fields: {} };
  }
}

export async function deleteDraft(id: unknown): Promise<DeleteResult> {
  if (!(await currentAdmin())) redirect(LOGIN_PAGE);
  if (typeof id !== "string" || !POST_ID.test(id)) return { ok: false };
  try {
    await removeDraft(id);
    refreshDashboard();
    return { ok: true };
  } catch (error: unknown) {
    console.error("[admin] deleting draft failed", error);
    return { ok: false };
  }
}

/**
 * Store one photo for use inside a story and return its address. Photos are sent
 * one at a time as they are added, so a story with several never goes over the
 * request size limit.
 */
export async function addStoryPhoto(formData: FormData): Promise<PhotoResult> {
  if (!(await currentAdmin())) return { ok: false, error: "signedOut" };
  try {
    const photo = await readPhoto(formData, "photo");
    if (!photo || photo === "invalid") return { ok: false, error: "imageFile" };
    return { ok: true, src: await saveUpload(photo) };
  } catch (error: unknown) {
    console.error("[admin] adding a story photo failed", error);
    return { ok: false, error: "saveFailed" };
  }
}
