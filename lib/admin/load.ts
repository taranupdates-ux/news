import { needsSetup } from "@/lib/db-errors";
import { getDraft, listDrafts } from "@/lib/newsroom/draft-store";
import type { NewsroomDraft, NewsroomPost } from "@/lib/newsroom/schema";
import { listPosts } from "@/lib/newsroom/store";

export interface LoadedStories {
  posts: NewsroomPost[];
  /** When the list was read; "2 hours ago" and the weekly chart are measured from here. */
  now: number;
}

/** Every published story for a dashboard page, or null when the database can't be reached. */
export async function loadStories(): Promise<LoadedStories | null> {
  try {
    const posts = await listPosts();
    return { posts, now: Date.now() };
  } catch (error: unknown) {
    console.error("[admin] could not list stories", error);
    return null;
  }
}

/** "notReady" when the drafts table isn't there yet, null when the database can't be reached. */
async function loadFromDrafts<T>(read: () => Promise<T>): Promise<T | "notReady" | null> {
  try {
    return await read();
  } catch (error: unknown) {
    if (needsSetup(error)) return "notReady";
    console.error("[admin] could not read drafts", error);
    return null;
  }
}

/** Every draft for the drafts page. */
export function loadDrafts(): Promise<{ drafts: NewsroomDraft[]; now: number } | "notReady" | null> {
  return loadFromDrafts(async () => ({ drafts: await listDrafts(), now: Date.now() }));
}

/** One draft; `draft` is null when it was published or deleted. */
export function loadDraft(id: string): Promise<{ draft: NewsroomDraft | null } | "notReady" | null> {
  return loadFromDrafts(async () => ({ draft: await getDraft(id) }));
}
