import { z } from "zod";
import { CATEGORIES, DEFAULT_LOCALE, LOCALES } from "@/lib/i18n";
import { customSlug } from "@/lib/slug";
import { bodyText } from "./body";
import { uploadName } from "./photo";
import { cleanLine, cleanText } from "./text";

/** Character limits shared by the form (counters, maxLength) and the server check. */
export const LIMITS = {
  title: { min: 12, max: 160 },
  slug: { max: 80 },
  summary: { min: 40, max: 400 },
  body: { min: 150, max: 20_000 },
  author: { min: 2, max: 80 },
  imageUrl: { max: 600 },
} as const;

/** Uploaded photos: JPG, PNG or WebP up to 3 MB (checked by file signature, not by name). */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
export type ImageType = "jpg" | "png" | "webp";
export const IMAGE_MIME: Record<ImageType, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** Field names double as error keys, so the form can show a translated message per field. */
export type PostField = "lang" | "category" | "title" | "slug" | "summary" | "body" | "author" | "imageUrl" | "imageFile";

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const line = (key: PostField, min: number, max: number) =>
  z.string(key).transform(cleanLine).pipe(z.string().min(min, key).max(max, key));

const imageUrlSchema = z
  .string("imageUrl")
  .transform((v) => v.trim())
  .pipe(z.string().max(LIMITS.imageUrl.max, "imageUrl").refine((v) => v === "" || isHttpsUrl(v), "imageUrl"));

/** The words of the story's address. Empty means: make them from the headline. */
const slugSchema = line("slug", 0, LIMITS.slug.max).transform(customSlug);

export const postInputSchema = z.object({
  lang: z.enum(LOCALES, "lang"),
  category: z.enum(CATEGORIES, "category"),
  title: line("title", LIMITS.title.min, LIMITS.title.max),
  slug: slugSchema,
  summary: line("summary", LIMITS.summary.min, LIMITS.summary.max),
  body: z
    .string("body")
    .transform(cleanText)
    // Photos inside the story don't count towards its minimum length.
    .pipe(z.string().max(LIMITS.body.max, "body").refine((v) => bodyText(v).length >= LIMITS.body.min, "body")),
  author: line("author", LIMITS.author.min, LIMITS.author.max),
  imageUrl: imageUrlSchema,
});

export type PostInput = z.infer<typeof postInputSchema>;

/** An unfinished story: every field may be empty, but none may be longer than a story allows. */
export const draftInputSchema = z.object({
  lang: z.enum(LOCALES, "lang").default(DEFAULT_LOCALE),
  category: z.preprocess((v) => v || null, z.enum(CATEGORIES, "category").nullable()),
  title: line("title", 0, LIMITS.title.max),
  slug: slugSchema,
  summary: line("summary", 0, LIMITS.summary.max),
  body: z.string("body").transform(cleanText).pipe(z.string().max(LIMITS.body.max, "body")),
  author: line("author", 0, LIMITS.author.max),
  imageUrl: imageUrlSchema,
});

export type DraftInput = z.infer<typeof draftInputSchema>;

export type FieldErrors = Partial<Record<PostField, PostField>>;
export type ParseResult<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

/** Each failing field maps to its own error key. */
function parseFields<T>(schema: z.ZodType<T>, raw: Record<string, unknown>): ParseResult<T> {
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, data: result.data };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string" && field in postInputSchema.shape) errors[field as PostField] = field as PostField;
  }
  return { ok: false, errors };
}

/** Validate the text fields of the publish form. */
export const parsePostInput = (raw: Record<string, unknown>): ParseResult<PostInput> => parseFields(postInputSchema, raw);

/** Validate the same fields for a draft. */
export const parseDraftInput = (raw: Record<string, unknown>): ParseResult<DraftInput> => parseFields(draftInputSchema, raw);

/** Identify an uploaded photo by its first bytes. Returns null for anything that isn't JPG, PNG or WebP. */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "png";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

/** The id of a story or a draft. */
export const POST_ID = /^[0-9a-f]{10}$/;

// Checked on read too, so a hand-edited row can't slip a javascript: or data: URL into pages.
const storedImage = z
  .string()
  .refine((v) => uploadName(v) !== null || isHttpsUrl(v))
  .nullable();
// Null on a database that has no slug column yet.
const storedSlug = z
  .string()
  .nullish()
  .transform((v) => customSlug(v ?? ""));
const storedTime = z.string().refine((v) => !Number.isNaN(Date.parse(v)));

/** A story as stored in the database. */
export const storedPostSchema = z.object({
  id: z.string().regex(POST_ID),
  lang: z.enum(LOCALES),
  category: z.enum(CATEGORIES),
  title: z.string().min(1),
  slug: storedSlug,
  summary: z.string(),
  body: z.string(),
  author: z.string(),
  image: storedImage,
  publishedAt: storedTime,
});

export type NewsroomPost = z.infer<typeof storedPostSchema>;

/** An unpublished story as stored in the database. */
export const storedDraftSchema = z.object({
  id: z.string().regex(POST_ID),
  lang: z.enum(LOCALES),
  category: z.enum(CATEGORIES).nullable(),
  title: z.string(),
  slug: storedSlug,
  summary: z.string(),
  body: z.string(),
  author: z.string(),
  image: storedImage,
  updatedAt: storedTime,
});

export type NewsroomDraft = z.infer<typeof storedDraftSchema>;
