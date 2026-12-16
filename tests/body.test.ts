import { describe, expect, it } from "vitest";
import { bodyText, fromEditorBlocks, insertPhoto, parseBody, removePhoto, storyPhotos, toEditorBlocks, withBodyWords } from "../lib/newsroom/body";
import { parsePostInput } from "../lib/newsroom/schema";

const A = "/media/00000000-0000-0000-0000-000000000000.jpg";
const B = "/media/11111111-1111-1111-1111-111111111111.png";
const BODY = `One.\nTwo.\n\n![Bus stand](${A})\n\nThree.`;

describe("photos inside a story", () => {
  it("reads paragraphs and photos in order", () => {
    expect(parseBody(BODY)).toEqual([
      { type: "text", text: "One." },
      { type: "text", text: "Two." },
      { type: "photo", src: A, caption: "Bus stand" },
      { type: "text", text: "Three." },
    ]);
  });

  it.each(["![x](javascript:alert(1))", "![x](https://example.com/a.jpg)", "![x](/media/../secret.jpg)", `See ![x](${A}) here`])(
    "shows anything but an upload on its own line as plain text: %s",
    (line) => expect(parseBody(line)).toEqual([{ type: "text", text: line }]),
  );

  it("lists the main photo and the ones in the text", () => {
    expect(storyPhotos({ image: B, body: BODY })).toEqual([B, A]);
    expect(storyPhotos({ image: null, body: "No photos." })).toEqual([]);
  });

  it("keeps the original when translated lines no longer match up", () => {
    expect(withBodyWords(BODY, "Just one line")).toBe(BODY);
  });

  it("doesn't count photos towards the shortest story allowed", () => {
    const story = { lang: "en", category: "news", title: "A headline long enough", slug: "", summary: "A summary that is comfortably over forty characters.", author: "Desk", imageUrl: "" };
    const photos = Array(5).fill(`![](${A})`).join("\n");
    expect(bodyText(`Short.\n${photos}`)).toBe("Short.");
    expect(parsePostInput({ ...story, body: `Short.\n${photos}` })).toEqual({ ok: false, errors: { body: "body" } });
    expect(parsePostInput({ ...story, body: `${"Long enough. ".repeat(13)}\n${photos}` }).ok).toBe(true);
  });
});

describe("the story editor", () => {
  it("opens a saved story and saves it back unchanged", () => {
    expect(toEditorBlocks(BODY).map((b) => b.type)).toEqual(["text", "photo", "text"]);
    expect(fromEditorBlocks(toEditorBlocks(BODY))).toBe(BODY);
    expect(toEditorBlocks("")).toEqual([{ type: "text", text: "", key: 0 }]);
  });

  it("adds a photo after the paragraph being typed, never inside it", () => {
    const blocks = insertPhoto(toEditorBlocks("First one.\nSecond one."), { key: 0, offset: 3 }, A);
    expect(fromEditorBlocks(blocks)).toBe(`First one.\n\n![](${A})\n\nSecond one.`);
    expect(new Set(blocks.map((b) => b.key)).size).toBe(3);
  });

  it("adds a photo at the top when the caret is at the start, and at the end when nothing was typed in", () => {
    expect(fromEditorBlocks(insertPhoto(toEditorBlocks("Text."), { key: 0, offset: 0 }, A))).toBe(`![](${A})\n\nText.`);
    expect(fromEditorBlocks(insertPhoto(toEditorBlocks("Text."), null, A))).toBe(`Text.\n\n![](${A})`);
  });

  it("keeps photos added one after another in order", () => {
    const first = insertPhoto(toEditorBlocks("One.\nTwo."), { key: 0, offset: 1 }, A);
    expect(fromEditorBlocks(insertPhoto(first, { after: A }, B))).toBe(`One.\n\n![](${A})\n\n![](${B})\n\nTwo.`);
    // The earlier photo was removed meanwhile: the end of the story.
    expect(fromEditorBlocks(insertPhoto(toEditorBlocks("One."), { after: A }, B))).toBe(`One.\n\n![](${B})`);
  });

  it("removes a photo and joins the text around it", () => {
    const blocks = toEditorBlocks(BODY);
    expect(fromEditorBlocks(removePhoto(blocks, 1))).toBe("One.\nTwo.\n\nThree.");
    expect(removePhoto(blocks, 0)).toEqual(blocks);
  });

  it("keeps a caption with square brackets readable", () => {
    const blocks = toEditorBlocks(BODY).map((b) => (b.type === "photo" ? { ...b, caption: "Stand [file photo]" } : b));
    expect(parseBody(fromEditorBlocks(blocks))[2]).toMatchObject({ caption: "Stand (file photo)" });
  });
});
