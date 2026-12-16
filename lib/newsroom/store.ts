import { randomUUID } from "node:crypto";
import { cache } from "react";
import { z } from "zod";
import { db } from "@/lib/db";
import { needsSetup } from "@/lib/db-errors";
import { articleId } from "@/lib/parse";
import { storyPhotos } from "./body";
import { MEDIA_PREFIX, UPLOAD_NAME, uploadName } from "./photo";
import { detectImageType, IMAGE_MIME, storedPostSchema, type ImageType, type NewsroomPost, type PostInput } from "./schema";

/**
 * Stories written in the admin dashboard and their photos, stored in Neon
 * Postgres (tables in db/schema.sql). Photos live in the `media` table and are
 * served by app/media/[file]/route.ts, so nothing depends on local disk.
 */

interface PostRow {
  id: string;
  lang: string;
  category: string;
  title: string;
  summary: string;
  body: string;
  author: string;
  image: string | null;
  slug: string | null;
  published_at: Date | string;
}

// The slug is read through to_jsonb, which gives null where the column is missing,
// so readers still get their pages on a database that `pnpm db:setup` hasn't updated.
const POST_COLUMNS = "id, lang, category, title, summary, body, author, image, to_jsonb(posts) ->> 'slug' AS slug, published_at";

/** Rows are checked on the way out too, so a hand-edited row can't slip a javascript: URL into pages. */
function toPost(row: PostRow): NewsroomPost {
  const parsed = storedPostSchema.safeParse({ ...row, publishedAt: new Date(row.published_at).toISOString() });
  if (!parsed.success) throw new Error(`Story ${row.id} in the database is not valid: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/**
 * Cache tag on the story list. Neon queries over fetch, so on the reader site's
 * ISR pages Next.js keeps the result in its data cache; publishing or deleting
 * expires this tag so the change shows at once instead of after the cache window.
 */
export const POSTS_TAG = "newsroom-posts";

/** Every published story, newest first. Deduplicated per request, since many sections ask for it. */
export const listPosts = cache(async (): Promise<NewsroomPost[]> => {
  const rows = (await db().query(`SELECT ${POST_COLUMNS} FROM posts ORDER BY published_at DESC`, [], {
    fetchOptions: { next: { tags: [POSTS_TAG] } },
  })) as PostRow[];
  return rows.map(toPost);
});

export async function createPost(input: PostInput, image: string | null = null, now = new Date()): Promise<NewsroomPost> {
  const id = articleId(`newsroom:${randomUUID()}`);
  const rows = (await db().query(
    `INSERT INTO posts (id, lang, category, title, summary, body, author, image, slug, published_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING ${POST_COLUMNS}`,
    [id, input.lang, input.category, input.title, input.summary, input.body, input.author, image, input.slug, now.toISOString()],
  )) as PostRow[];
  return toPost(rows[0]);
}

/**
 * Publish a draft: the story is added and the draft removed in one statement,
 * so it can't be lost halfway or published twice. Returns null if the draft is
 * gone (published or deleted in another tab).
 */
export async function publishDraft(draftId: string, input: PostInput, image: string | null, now = new Date()): Promise<NewsroomPost | null> {
  const id = articleId(`newsroom:${randomUUID()}`);
  const rows = (await db().query(
    `WITH taken AS (DELETE FROM drafts WHERE id = $11 RETURNING id)
     INSERT INTO posts (id, lang, category, title, summary, body, author, image, slug, published_at)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz FROM taken
     RETURNING ${POST_COLUMNS}`,
    [id, input.lang, input.category, input.title, input.summary, input.body, input.author, image, input.slug, now.toISOString(), draftId],
  )) as PostRow[];
  return rows[0] ? toPost(rows[0]) : null;
}

/** One story by id, read fresh (not from the cached list), or null if there is none. */
export async function getPost(id: string): Promise<NewsroomPost | null> {
  const rows = (await db().query(`SELECT ${POST_COLUMNS} FROM posts WHERE id = $1`, [id])) as PostRow[];
  return rows[0] ? toPost(rows[0]) : null;
}

/**
 * Replace a story's text, address, language, section and photo. Its id stays,
 * so links to it keep working even when the slug changes, and so does its
 * publish time. Returns null if the story is gone.
 */
export async function updatePost(id: string, input: PostInput, image: string | null): Promise<NewsroomPost | null> {
  const rows = (await db().query(
    `UPDATE posts SET lang = $2, category = $3, title = $4, summary = $5, body = $6, author = $7, image = $8, slug = $9
     WHERE id = $1
     RETURNING ${POST_COLUMNS}`,
    [id, input.lang, input.category, input.title, input.summary, input.body, input.author, image, input.slug],
  )) as PostRow[];
  return rows[0] ? toPost(rows[0]) : null;
}

/** Remove a story and its uploaded photos. Returns the removed story, or null if there was none. */
export async function deletePost(id: string): Promise<NewsroomPost | null> {
  const rows = (await db().query(`DELETE FROM posts WHERE id = $1 RETURNING ${POST_COLUMNS}`, [id])) as PostRow[];
  const removed = rows[0] ? toPost(rows[0]) : null;
  if (removed) await discardPhotos(storyPhotos(removed));
  return removed;
}

/**
 * Delete uploads a story no longer uses. Links to other sites are left alone.
 * By now the story itself is saved or deleted, so a leftover file is only
 * logged and never turns that into an error.
 */
export async function discardPhotos(photos: readonly (string | null)[]): Promise<void> {
  for (const name of new Set(photos.map(uploadName))) {
    if (!name) continue;
    try {
      await removeUpload(name);
    } catch (error: unknown) {
      console.error("[newsroom] could not remove photo", error);
    }
  }
}

/** Save an uploaded photo after checking its signature. Returns its public path. */
export async function saveUpload(bytes: Uint8Array): Promise<string> {
  const type = detectImageType(bytes);
  if (!type) throw new Error("Unsupported image type");
  const name = `${randomUUID()}.${type}`;
  // Sent as base64 text and decoded in Postgres, so the bytes survive the HTTP driver unchanged.
  await db().query("INSERT INTO media (name, mime, bytes) VALUES ($1, $2, decode($3, 'base64'))", [
    name,
    IMAGE_MIME[type],
    Buffer.from(bytes).toString("base64"),
  ]);
  return `${MEDIA_PREFIX}${name}`;
}

/** Delete an upload, unless a story or draft still shows it. */
export async function removeUpload(name: string): Promise<void> {
  if (!UPLOAD_NAME.test(name)) return;
  const unusedIn = (table: "posts" | "drafts") => `NOT EXISTS (SELECT 1 FROM ${table} WHERE image = $2 OR strpos(body, $2) > 0)`;
  const remove = `DELETE FROM media WHERE name = $1 AND ${unusedIn("posts")}`;
  const params = [name, `${MEDIA_PREFIX}${name}`];
  try {
    await db().query(`${remove} AND ${unusedIn("drafts")}`, params);
  } catch (error: unknown) {
    if (!needsSetup(error)) throw error;
    // No drafts table yet, so no draft can be using the photo.
    await db().query(remove, params);
  }
}

/** Read an uploaded photo by name. Names are checked against a strict pattern before any query. */
export async function readUpload(name: string): Promise<{ bytes: Buffer; type: string } | null> {
  const match = UPLOAD_NAME.exec(name);
  if (!match) return null;
  const rows = (await db().query("SELECT encode(bytes, 'base64') AS data FROM media WHERE name = $1", [name])) as { data: string }[];
  if (!rows[0]) return null;
  return { bytes: Buffer.from(rows[0].data, "base64"), type: IMAGE_MIME[match[1] as ImageType] };
}
