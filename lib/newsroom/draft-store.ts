import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { articleId } from "@/lib/parse";
import { storyPhotos } from "./body";
import { storedDraftSchema, type DraftInput, type NewsroomDraft } from "./schema";
import { discardPhotos } from "./store";

/**
 * Unfinished stories (the `drafts` table in db/schema.sql). Only the dashboard
 * reads them; publishing one is publishDraft in ./store.
 */

interface DraftRow {
  id: string;
  lang: string;
  category: string | null;
  title: string;
  summary: string;
  body: string;
  author: string;
  image: string | null;
  slug: string | null;
  updated_at: Date | string;
}

const DRAFT_COLUMNS = "id, lang, category, title, summary, body, author, image, slug, updated_at";

function toDraft(row: DraftRow): NewsroomDraft {
  const parsed = storedDraftSchema.safeParse({ ...row, updatedAt: new Date(row.updated_at).toISOString() });
  if (!parsed.success) throw new Error(`Draft ${row.id} in the database is not valid: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** Every draft, last changed first. */
export async function listDrafts(): Promise<NewsroomDraft[]> {
  const rows = (await db().query(`SELECT ${DRAFT_COLUMNS} FROM drafts ORDER BY updated_at DESC`, [])) as DraftRow[];
  return rows.map(toDraft);
}

export async function getDraft(id: string): Promise<NewsroomDraft | null> {
  const rows = (await db().query(`SELECT ${DRAFT_COLUMNS} FROM drafts WHERE id = $1`, [id])) as DraftRow[];
  return rows[0] ? toDraft(rows[0]) : null;
}

/**
 * Save a new draft (no id) or an existing one. If the existing draft was
 * deleted meanwhile it is made again, so the text the admin typed is never lost.
 */
export async function putDraft(id: string | null, input: DraftInput, image: string | null, now = new Date()): Promise<NewsroomDraft> {
  const rows = (await db().query(
    `INSERT INTO drafts (id, lang, category, title, summary, body, author, image, slug, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (id) DO UPDATE SET lang = EXCLUDED.lang, category = EXCLUDED.category, title = EXCLUDED.title,
       summary = EXCLUDED.summary, body = EXCLUDED.body, author = EXCLUDED.author, image = EXCLUDED.image, slug = EXCLUDED.slug, updated_at = EXCLUDED.updated_at
     RETURNING ${DRAFT_COLUMNS}`,
    [id ?? articleId(`draft:${randomUUID()}`), input.lang, input.category, input.title, input.summary, input.body, input.author, image, input.slug, now.toISOString()],
  )) as DraftRow[];
  return toDraft(rows[0]);
}

/** Remove a draft and its uploaded photos. Returns the removed draft, or null if there was none. */
export async function removeDraft(id: string): Promise<NewsroomDraft | null> {
  const rows = (await db().query(`DELETE FROM drafts WHERE id = $1 RETURNING ${DRAFT_COLUMNS}`, [id])) as DraftRow[];
  const removed = rows[0] ? toDraft(rows[0]) : null;
  if (removed) await discardPhotos(storyPhotos(removed));
  return removed;
}
