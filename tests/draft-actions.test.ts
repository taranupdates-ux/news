import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  currentAdmin: vi.fn(),
  getDraft: vi.fn(),
  putDraft: vi.fn(),
  removeDraft: vi.fn(),
  createPost: vi.fn(),
  publishDraft: vi.fn(),
  saveUpload: vi.fn(),
  discardPhotos: vi.fn(),
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath, updateTag: mocks.updateTag }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
vi.mock("@/lib/admin/session", () => ({ adminConfigured: () => true, clientAddress: vi.fn(), currentAdmin: mocks.currentAdmin, endSession: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/newsroom/meta-store", () => ({ saveMetaOverrides: vi.fn(), metaOverridesFor: async () => ({}) }));
vi.mock("@/lib/translate/articles", () => ({ localizeStories: async (articles: object[]) => articles }));
vi.mock("@/lib/newsroom/draft-store", () => ({
  getDraft: mocks.getDraft,
  putDraft: mocks.putDraft,
  removeDraft: mocks.removeDraft,
}));
vi.mock("@/lib/newsroom/store", () => ({
  createPost: mocks.createPost,
  publishDraft: mocks.publishDraft,
  getPost: vi.fn(),
  updatePost: vi.fn(),
  deletePost: vi.fn(),
  discardPhotos: mocks.discardPhotos,
  saveUpload: mocks.saveUpload,
  POSTS_TAG: "newsroom-posts",
}));

import { publishStory } from "../app/admin/actions";
import { addStoryPhoto, deleteDraft, saveDraft } from "../app/admin/draft-actions";

const ID = "abcdef0123";
const UPLOAD = "/media/00000000-0000-0000-0000-000000000000.png";
const INSIDE = "/media/11111111-1111-1111-1111-111111111111.png";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const idle = { status: "idle" as const, version: 3 };

const blank = { lang: "en", title: "", slug: "", summary: "", body: "", author: "", imageUrl: "" };
const complete = {
  ...blank,
  category: "news",
  title: "Ludhiana gets a new bus terminal",
  summary: "The city opened a bus terminal with 40 bays on Friday, near the clock tower.",
  body: "The terminal took two years to build. ".repeat(6).trim(),
  author: "Harpreet Kaur",
};

function form(fields: Record<string, string | File>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}
const draft = (overrides: object = {}) => ({ ...blank, id: ID, category: null, image: null, updatedAt: "2026-12-01T00:00:00.000Z", ...overrides });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.currentAdmin.mockResolvedValue({ id: 1, email: "admin@example.com", passwordHash: "x" });
  mocks.putDraft.mockImplementation(async (id: string | null, input: object, image: string | null) => draft({ ...input, id: id ?? ID, image }));
});

describe("saveDraft action", () => {
  it("saves a story with only a headline, and touches nothing readers see", async () => {
    const result = await saveDraft(idle, form({ ...blank, title: "Half" }));
    expect(mocks.putDraft).toHaveBeenCalledWith(null, expect.objectContaining({ title: "Half", category: null, body: "" }), null);
    // The version stays, so the form keeps what is being typed.
    expect(result).toMatchObject({ status: "draftSaved", version: 3, draft: { id: ID } });
    expect(mocks.updateTag).not.toHaveBeenCalled();
    expect(mocks.revalidatePath.mock.calls).toEqual([["/admin", "layout"]]);
  });

  it("updates the same draft, keeping its photo and deleting one taken out of the text", async () => {
    mocks.getDraft.mockResolvedValue(draft({ image: UPLOAD, body: `![](${INSIDE})` }));
    await saveDraft(idle, form({ ...blank, draftId: ID, title: "Half" }));
    expect(mocks.putDraft).toHaveBeenCalledWith(ID, expect.anything(), UPLOAD);
    expect(mocks.discardPhotos).toHaveBeenCalledWith([INSIDE]);
  });

  it("refuses an empty draft, a bad field, a bad id or a signed-out visitor", async () => {
    expect(await saveDraft(idle, form(blank))).toMatchObject({ message: "draftEmpty" });
    expect(await saveDraft(idle, form({ ...blank, title: "x".repeat(161) }))).toMatchObject({ message: "draftInvalid", fields: { title: true } });
    expect(await saveDraft(idle, form({ ...blank, title: "Half", draftId: "../etc" }))).toMatchObject({ message: "draftGone" });
    mocks.currentAdmin.mockResolvedValue(null);
    expect(await saveDraft(idle, form({ ...blank, title: "Half" }))).toMatchObject({ message: "signedOut" });
    expect(mocks.putDraft).not.toHaveBeenCalled();
  });

  it("says so when the drafts table hasn't been added, and keeps no stray upload", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.saveUpload.mockResolvedValue(UPLOAD);
    mocks.putDraft.mockRejectedValue(Object.assign(new Error("no table"), { code: "42P01" }));
    const result = await saveDraft(idle, form({ ...blank, title: "Half", imageFile: new File([PNG], "a.png") }));
    expect(result).toMatchObject({ status: "error", message: "notReady" });
    expect(mocks.discardPhotos).toHaveBeenCalledWith([UPLOAD]);
    quiet.mockRestore();
  });
});

describe("publishing a draft", () => {
  const post = (image: string | null) => ({ ...complete, id: "0123456789", image, publishedAt: "2026-12-02T00:00:00.000Z" });

  it("publishes with the draft's photo and removes the draft", async () => {
    mocks.getDraft.mockResolvedValue(draft({ image: UPLOAD }));
    mocks.publishDraft.mockResolvedValue(post(UPLOAD));
    const result = await publishStory(idle, form({ ...complete, draftId: ID }));
    expect(mocks.publishDraft).toHaveBeenCalledWith(ID, expect.objectContaining({ title: complete.title }), UPLOAD);
    expect(mocks.createPost).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "success", version: 4 });
  });

  it("publishes at the address typed in the form", async () => {
    mocks.createPost.mockImplementation(async (input: object) => ({ ...post(null), ...input }));
    const result = await publishStory(idle, form({ ...complete, slug: "New Bus Terminal" }));
    expect(mocks.createPost).toHaveBeenCalledWith(expect.objectContaining({ slug: "new-bus-terminal" }), null);
    expect(result).toMatchObject({ status: "success", href: "/news/new-bus-terminal-0123456789" });
  });

  it("says so when the database hasn't been updated for addresses", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.createPost.mockRejectedValue(Object.assign(new Error("no column"), { code: "42703" }));
    expect(await publishStory(idle, form(complete))).toMatchObject({ status: "error", message: "notReady" });
    quiet.mockRestore();
  });

  it("never publishes a draft twice", async () => {
    mocks.getDraft.mockResolvedValue(null);
    expect(await publishStory(idle, form({ ...complete, draftId: ID }))).toMatchObject({ message: "draftGone" });
    mocks.getDraft.mockResolvedValue(draft());
    mocks.publishDraft.mockResolvedValue(null);
    expect(await publishStory(idle, form({ ...complete, draftId: ID }))).toMatchObject({ message: "draftGone" });
    expect(mocks.createPost).not.toHaveBeenCalled();
  });

  it("holds an unfinished draft to the same rules as any story", async () => {
    expect(await publishStory(idle, form({ ...blank, title: "Half", draftId: ID }))).toMatchObject({ message: "invalid", fields: { title: true, body: true, category: true } });
    expect(mocks.publishDraft).not.toHaveBeenCalled();
  });
});

describe("addStoryPhoto and deleteDraft actions", () => {
  it("stores a picture and refuses anything else", async () => {
    mocks.saveUpload.mockResolvedValue(UPLOAD);
    expect(await addStoryPhoto(form({ photo: new File([PNG], "a.png") }))).toEqual({ ok: true, src: UPLOAD });
    expect(await addStoryPhoto(form({ photo: new File(["<svg/>"], "a.png") }))).toEqual({ ok: false, error: "imageFile" });
    expect(await addStoryPhoto(form({}))).toEqual({ ok: false, error: "imageFile" });
    expect(mocks.saveUpload).toHaveBeenCalledTimes(1);
  });

  it("needs a signed-in admin", async () => {
    mocks.currentAdmin.mockResolvedValue(null);
    expect(await addStoryPhoto(form({ photo: new File([PNG], "a.png") }))).toEqual({ ok: false, error: "signedOut" });
    await expect(deleteDraft(ID)).rejects.toThrow("redirect:/admin/login");
    expect(mocks.saveUpload).not.toHaveBeenCalled();
    expect(mocks.removeDraft).not.toHaveBeenCalled();
  });

  it("deletes a draft by id only", async () => {
    expect(await deleteDraft("1; DROP TABLE drafts")).toEqual({ ok: false });
    expect(await deleteDraft(ID)).toEqual({ ok: true });
    expect(mocks.removeDraft).toHaveBeenCalledExactlyOnceWith(ID);
  });
});
