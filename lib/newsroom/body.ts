import { uploadName } from "./photo";
import { cleanLine } from "./text";

/**
 * A story's text with photos between its paragraphs. It is stored as plain
 * text, one paragraph per line; a photo is a line of its own:
 *
 *   ![caption](/media/<name>.jpg)
 *
 * Only our own uploads count as photos. Any other line is shown as text.
 */

export interface TextBlock {
  type: "text";
  text: string;
}
export interface PhotoBlock {
  type: "photo";
  src: string;
  caption: string;
}
export type BodyBlock = TextBlock | PhotoBlock;

export const CAPTION_MAX = 200;

const PHOTO_LINE = /^!\[([^[\]]*)\]\((\S+)\)$/;

function readPhotoLine(line: string): PhotoBlock | null {
  const match = PHOTO_LINE.exec(line.trim());
  if (!match || !uploadName(match[2])) return null;
  return { type: "photo", src: match[2], caption: match[1].trim() };
}

function photoLine({ src, caption }: Pick<PhotoBlock, "src" | "caption">): string {
  // Square brackets would end the caption early.
  const safe = cleanLine(caption).replace(/\[/g, "(").replace(/\]/g, ")");
  return `![${safe}](${src})`;
}

/** The story as readers see it: one block per paragraph or photo. */
export function parseBody(body: string): BodyBlock[] {
  return body
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => readPhotoLine(line) ?? { type: "text", text: line });
}

/** The written text without the photos, for the length check. */
export function bodyText(body: string): string {
  return body
    .split("\n")
    .filter((line) => !readPhotoLine(line))
    .join("\n")
    .trim();
}

/** Every photo a story uses: the main one and those inside the text. */
export function storyPhotos(story: { image: string | null; body: string }): string[] {
  const inside = parseBody(story.body).flatMap((block) => (block.type === "photo" ? [block.src] : []));
  return story.image ? [story.image, ...inside] : inside;
}

/** The words of a body, line for line, with each photo reduced to its caption. This is what gets translated. */
export function bodyWords(body: string): string {
  return body
    .split("\n")
    .map((line) => readPhotoLine(line)?.caption ?? line)
    .join("\n");
}

/** Put the photos of `body` back around its translated words (from bodyWords). */
export function withBodyWords(body: string, words: string): string {
  const lines = body.split("\n");
  const translated = words.split("\n");
  // Lines that no longer match up would move photos to the wrong place.
  if (translated.length !== lines.length) return body;
  return lines
    .map((line, i) => {
      const photo = readPhotoLine(line);
      return photo ? photoLine({ src: photo.src, caption: translated[i] }) : translated[i];
    })
    .join("\n");
}

/**
 * The same story as the editor holds it: text boxes with photos between them,
 * always starting and ending with a text box so there is room to type anywhere.
 */
export type EditorBlock = BodyBlock & { key: number };

export function toEditorBlocks(body: string): EditorBlock[] {
  const blocks: BodyBlock[] = [];
  let text: string[] = [];
  const closeText = () => {
    blocks.push({ type: "text", text: text.join("\n").trim() });
    text = [];
  };
  for (const line of body.split("\n")) {
    const photo = readPhotoLine(line);
    if (!photo) {
      text.push(line);
      continue;
    }
    closeText();
    blocks.push(photo);
  }
  closeText();
  return blocks.map((block, key) => ({ ...block, key }));
}

export function fromEditorBlocks(blocks: readonly EditorBlock[]): string {
  return blocks
    .map((block) => (block.type === "photo" ? photoLine(block) : block.text.trim()))
    .filter(Boolean)
    .join("\n\n");
}

/** Where the next photo goes: where the admin was last typing, or right after the photo just added. */
export type PhotoSpot = { key: number; offset: number } | { after: string };

/** The text box a photo goes into, and where in its text. The end of the story when the spot is gone. */
function locate(blocks: readonly EditorBlock[], spot: PhotoSpot | null): { index: number; at: number } {
  if (spot && "after" in spot) {
    const photo = blocks.findIndex((b) => b.type === "photo" && b.src === spot.after);
    if (photo >= 0) return { index: photo + 1, at: 0 };
  }
  if (spot && "key" in spot) {
    const index = blocks.findIndex((b) => b.key === spot.key);
    const box = blocks[index];
    if (box?.type === "text") return { index, at: splitPoint(box.text, spot.offset) };
  }
  return { index: blocks.length - 1, at: Infinity };
}

/** Between paragraphs, never inside one: before the line when the caret is at its start, otherwise after it. */
function splitPoint(text: string, offset: number): number {
  if (offset <= 0 || text[offset - 1] === "\n") return Math.max(0, offset);
  const end = text.indexOf("\n", offset);
  return end < 0 ? text.length : end;
}

/** Add a photo at `spot`, or at the end of the story. */
export function insertPhoto(blocks: readonly EditorBlock[], spot: PhotoSpot | null, src: string): EditorBlock[] {
  const { index, at } = locate(blocks, spot);
  const target = blocks[index];
  if (target?.type !== "text") return [...blocks];
  const key = Math.max(...blocks.map((b) => b.key)) + 1;
  return [
    ...blocks.slice(0, index),
    { ...target, text: target.text.slice(0, at).trimEnd() },
    { type: "photo", src, caption: "", key },
    { type: "text", text: target.text.slice(at).trimStart(), key: key + 1 },
    ...blocks.slice(index + 1),
  ];
}

/** Take a photo out and join the text around it. */
export function removePhoto(blocks: readonly EditorBlock[], key: number): EditorBlock[] {
  const index = blocks.findIndex((b) => b.key === key && b.type === "photo");
  const before = blocks[index - 1];
  const after = blocks[index + 1];
  if (before?.type !== "text" || after?.type !== "text") return [...blocks];
  const text = [before.text.trimEnd(), after.text.trimStart()].filter(Boolean).join("\n\n");
  return [...blocks.slice(0, index - 1), { ...before, text }, ...blocks.slice(index + 2)];
}
