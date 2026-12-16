"use server";

import { revalidatePath, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AttemptLimiter } from "@/lib/admin/auth";
import { LOGIN_PAGE } from "@/lib/admin/guard";
import { decoyHash, verifyPassword } from "@/lib/admin/password";
import { findAdminByEmail } from "@/lib/admin/repository";
import { adminConfigured, clientAddress, currentAdmin, endSession, startSession } from "@/lib/admin/session";
import { needsSetup } from "@/lib/db-errors";
import { articlePath } from "@/lib/format";
import { LOCALES } from "@/lib/i18n";
import { postToArticle } from "@/lib/newsroom/article";
import { storyPhotos } from "@/lib/newsroom/body";
import { getDraft } from "@/lib/newsroom/draft-store";
import { choosePhoto, droppedPhotos, readStoryForm, text } from "@/lib/newsroom/form";
import type { EditionMeta, MetaState, PublishState, SignInState } from "@/lib/newsroom/form-state";
import { parseMetaForm, storyMeta } from "@/lib/newsroom/meta";
import { metaOverridesFor, saveMetaOverrides } from "@/lib/newsroom/meta-store";
import { localizeStories } from "@/lib/translate/articles";
import type { Article } from "@/lib/types";
import { POST_ID, type NewsroomPost } from "@/lib/newsroom/schema";
import { createPost, deletePost, discardPhotos, getPost, POSTS_TAG, publishDraft, saveUpload, updatePost } from "@/lib/newsroom/store";

const ADMIN_HOME = "/admin";

const SIGN_IN_WINDOW_MS = 15 * 60 * 1000;
/** Five wrong attempts per address, then a 15-minute wait. */
const perAddress = new AttemptLimiter(5, SIGN_IN_WINDOW_MS);
/** Site-wide cap, so changing addresses doesn't buy unlimited guesses. */
const siteWide = new AttemptLimiter(30, SIGN_IN_WINDOW_MS);
const SITE_KEY = "*";

const credentialsSchema = z.object({
  email: z.string().trim().max(254).pipe(z.email()),
  password: z.string().min(1).max(200),
});

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  if (!adminConfigured()) return { error: "notConfigured" };

  const address = await clientAddress();
  const waitMs = Math.max(perAddress.retryAfterMs(address), siteWide.retryAfterMs(SITE_KEY));
  if (waitMs > 0) return { error: "tooManyAttempts", minutes: Math.max(1, Math.ceil(waitMs / 60_000)) };

  const parsed = credentialsSchema.safeParse({ email: text(formData, "email"), password: text(formData, "password") });
  let admin;
  try {
    admin = parsed.success ? await findAdminByEmail(parsed.data.email) : null;
    // Always run one password check, so an unknown email takes as long as a wrong password.
    const matches = await verifyPassword(parsed.success ? parsed.data.password : "", admin?.passwordHash ?? (await decoyHash()));
    if (!admin || !matches) admin = null;
  } catch (error: unknown) {
    console.error("[admin] sign-in failed", error);
    return { error: "unavailable" };
  }

  if (!admin) {
    perAddress.fail(address);
    siteWide.fail(SITE_KEY);
    return { error: "wrongCredentials" };
  }

  perAddress.reset(address);
  await startSession(admin);
  redirect(ADMIN_HOME);
}

export async function signOut(): Promise<void> {
  await endSession();
  redirect(LOGIN_PAGE);
}

async function savedState(post: NewsroomPost, version: number): Promise<PublishState> {
  refreshAfterChange();
  const article = postToArticle(post);
  return {
    status: "success",
    version: version + 1,
    title: post.title,
    href: articlePath(article.lang, article.slug),
    metas: await editionMetas(article),
    metaHref: `/admin/stories/${post.id}/edit#meta`,
  };
}

export async function publishStory(prev: PublishState, formData: FormData): Promise<PublishState> {
  const version = prev.version;
  if (!(await currentAdmin())) return { status: "error", version, message: "signedOut", fields: {} };
  // Set when the story was saved as a draft first; publishing it removes the draft.
  const draftId = text(formData, "draftId") || null;
  if (draftId && !POST_ID.test(draftId)) return { status: "error", version, message: "draftGone", fields: {} };

  const form = await readStoryForm(formData);
  if (!form.ok) return { status: "error", version, message: "invalid", fields: form.fields };

  let upload: string | null = null;
  try {
    const draft = draftId ? await getDraft(draftId) : null;
    if (draftId && !draft) return { status: "error", version, message: "draftGone", fields: {} };
    upload = form.photo ? await saveUpload(form.photo) : null;
    const image = choosePhoto(formData, upload, form.data.imageUrl, draft?.image ?? null);
    const post = draft ? await publishDraft(draft.id, form.data, image) : await createPost(form.data, image);
    if (!post) {
      // Published or deleted in another tab a moment ago.
      await discardPhotos([upload]);
      return { status: "error", version, message: "draftGone", fields: {} };
    }
    // Saved: the story now uses the upload, so a later error must not delete it.
    upload = null;
    if (draft) await discardPhotos(droppedPhotos(storyPhotos(draft), storyPhotos(post)));
    return await savedState(post, version);
  } catch (error: unknown) {
    console.error("[admin] publish failed", error);
    await discardPhotos([upload]);
    return { status: "error", version, message: needsSetup(error) ? "notReady" : "saveFailed", fields: {} };
  }
}

/**
 * Save changes to a published story. The main photo is replaced by a new upload
 * or link, removed when asked, and otherwise kept. Uploads the story no longer
 * shows, main or inside the text, are deleted.
 */
export async function updateStory(prev: PublishState, formData: FormData): Promise<PublishState> {
  const version = prev.version;
  if (!(await currentAdmin())) return { status: "error", version, message: "signedOut", fields: {} };
  const id = text(formData, "id");
  if (!id || !POST_ID.test(id)) return { status: "error", version, message: "missing", fields: {} };

  const form = await readStoryForm(formData);
  if (!form.ok) return { status: "error", version, message: "invalid", fields: form.fields };

  let upload: string | null = null;
  try {
    const current = await getPost(id);
    if (!current) return { status: "error", version, message: "missing", fields: {} };
    upload = form.photo ? await saveUpload(form.photo) : null;
    const post = await updatePost(id, form.data, choosePhoto(formData, upload, form.data.imageUrl, current.image));
    if (!post) {
      // Deleted while the admin was editing.
      await discardPhotos([upload]);
      return { status: "error", version, message: "missing", fields: {} };
    }
    upload = null;
    await discardPhotos(droppedPhotos(storyPhotos(current), storyPhotos(post)));
    return await savedState(post, version);
  } catch (error: unknown) {
    console.error("[admin] update failed", error);
    await discardPhotos([upload]);
    return { status: "error", version, message: needsSetup(error) ? "notReady" : "saveFailed", fields: {} };
  }
}

/**
 * The new story's search and share text in every edition. Translating it here
 * also saves the translations, so the first reader of each edition doesn't
 * wait for the translator. The story is already saved, so a failure here only
 * leaves the preview short; it never turns the publish into an error.
 */
async function editionMetas(article: Article): Promise<EditionMeta[]> {
  try {
    const [editions, custom] = await Promise.all([
      Promise.all(LOCALES.map(async (lang) => (await localizeStories([article], lang))[0])),
      metaOverridesFor(article.id),
    ]);
    return editions.map((edition) => {
      const original = edition.lang === article.lang;
      return { ...storyMeta(edition, custom[edition.lang]), original, translated: original || edition.title !== article.title };
    });
  } catch (error: unknown) {
    console.error("[admin] could not prepare the story's translations", error);
    return [{ ...storyMeta(article), original: true, translated: true }];
  }
}

/**
 * Save the admin's own search and share text for each edition of a story.
 * An empty field goes back to the automatic text.
 */
export async function saveStoryMeta(prev: MetaState, formData: FormData): Promise<MetaState> {
  const version = prev.version;
  if (!(await currentAdmin())) return { status: "error", version, message: "signedOut", fields: {} };
  const id = text(formData, "id");
  if (!id || !POST_ID.test(id)) return { status: "error", version, message: "missing", fields: {} };

  const form = parseMetaForm(Object.fromEntries(formData));
  if (!form.ok) return { status: "error", version, message: "invalid", fields: form.fields };

  try {
    if (!(await getPost(id))) return { status: "error", version, message: "missing", fields: {} };
    await saveMetaOverrides(id, form.overrides);
    refreshAfterChange();
    return { status: "success", version: version + 1 };
  } catch (error: unknown) {
    console.error("[admin] saving custom meta failed (has pnpm db:setup added the post_meta table?)", error);
    return { status: "error", version, message: "saveFailed", fields: {} };
  }
}

/**
 * After a story is published or deleted, make the change show at once:
 * - expire the cached story list (the database query sits in Next's data cache);
 * - drop every cached reader page (front pages, sections, story pages, RSS).
 *   The reader routes live under app/[lang], and revalidatePath with "layout"
 *   matches route files, so it takes the pattern "/[lang]". A literal "/en" names
 *   no route file and silently refreshes nothing. That covers all three
 *   editions; publishing is rare, so rebuilding the other two costs little.
 */
function refreshAfterChange(): void {
  updateTag(POSTS_TAG);
  revalidatePath("/[lang]", "layout");
  // Every dashboard page (overview, stories, publish) shows counts or lists of stories.
  revalidatePath(ADMIN_HOME, "layout");
}

export interface DeleteResult {
  ok: boolean;
}

export async function deleteStory(id: unknown): Promise<DeleteResult> {
  if (!(await currentAdmin())) redirect(LOGIN_PAGE);
  if (typeof id !== "string" || !POST_ID.test(id)) return { ok: false };

  try {
    await deletePost(id);
    refreshAfterChange();
    return { ok: true };
  } catch (error: unknown) {
    console.error("[admin] delete failed", error);
    return { ok: false };
  }
}
