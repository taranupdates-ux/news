import {
  detectImageType,
  MAX_IMAGE_BYTES,
  parseDraftInput,
  parsePostInput,
  type DraftInput,
  type ParseResult,
  type PostField,
  type PostInput,
} from "./schema";

/** Reading the story form on the server, for publishing, editing and drafts. */

export function text(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
}

/** Read an optional photo upload. Returns its bytes, null when none was chosen, or "invalid". */
export async function readPhoto(formData: FormData, name = "imageFile"): Promise<Uint8Array | null | "invalid"> {
  const file = formData.get(name);
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > MAX_IMAGE_BYTES) return "invalid";
  const bytes = new Uint8Array(await file.arrayBuffer());
  return detectImageType(bytes) ? bytes : "invalid";
}

export type FormResult<T> = { ok: true; data: T; photo: Uint8Array | null } | { ok: false; fields: Partial<Record<PostField, true>> };

async function readForm<T>(formData: FormData, parse: (raw: Record<string, unknown>) => ParseResult<T>): Promise<FormResult<T>> {
  const parsed = parse({
    // The language the story is written in; the other two editions translate it.
    lang: text(formData, "lang"),
    category: text(formData, "category"),
    title: text(formData, "title"),
    slug: text(formData, "slug") ?? "",
    summary: text(formData, "summary"),
    body: text(formData, "body"),
    author: text(formData, "author"),
    imageUrl: text(formData, "imageUrl") ?? "",
  });
  const photo = await readPhoto(formData);

  const fields: Partial<Record<PostField, true>> = {};
  if (!parsed.ok) for (const key of Object.keys(parsed.errors) as PostField[]) fields[key] = true;
  if (photo === "invalid") fields.imageFile = true;
  if (!parsed.ok || photo === "invalid") return { ok: false, fields };
  return { ok: true, data: parsed.data, photo };
}

/** A complete story, ready to publish. */
export const readStoryForm = (formData: FormData): Promise<FormResult<PostInput>> => readForm(formData, parsePostInput);

/** The same form, however unfinished. */
export const readDraftForm = (formData: FormData): Promise<FormResult<DraftInput>> => readForm(formData, parseDraftInput);

/** The main photo after a save: a new upload or link replaces the current one, which otherwise stays unless it was removed. */
export function choosePhoto(formData: FormData, upload: string | null, imageUrl: string, current: string | null): string | null {
  const keep = formData.get("removePhoto") === "on" ? null : current;
  return upload ?? (imageUrl || keep);
}

/** Photos of the earlier version that the saved one no longer shows. */
export function droppedPhotos(before: readonly string[], after: readonly string[]): string[] {
  return before.filter((src) => !after.includes(src));
}
