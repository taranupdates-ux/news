/** The readable words of story addresses. Free of server code, so the story form can show the address as it is typed. */

const HEADLINE_WORDS = 8;

/** Lower-case words joined by hyphens. Keeps Devanagari and Gurmukhi letters; everything else separates words. */
function hyphenate(text: string, maxWords = Infinity): string {
  return text
    .toLowerCase()
    .normalize("NFC")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, maxWords)
    .join("-");
}

/** The address words the admin typed, made safe for a URL. Empty when there is nothing usable in them. */
export function customSlug(text: string): string {
  return hyphenate(text);
}

/** The address words a headline gives when the admin chose none. */
export function headlineSlug(title: string): string {
  return hyphenate(title, HEADLINE_WORDS);
}

/** A full slug: the words, then the story's id, which is what finds the story. */
export function slugWithId(words: string, id: string): string {
  return words ? `${words}-${id}` : id;
}
