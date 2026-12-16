"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { addStoryPhoto } from "@/app/admin/draft-actions";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { fill, type Locale } from "@/lib/i18n";
import { CAPTION_MAX, insertPhoto, removePhoto, type EditorBlock, type PhotoSpot } from "@/lib/newsroom/body";
import type { PhotoResult } from "@/lib/newsroom/form-state";
import { LIMITS, MAX_IMAGE_BYTES } from "@/lib/newsroom/schema";
import type { NewsroomStrings } from "@/lib/newsroom/strings";
import { cn } from "@/lib/utils";

interface BodyEditorProps {
  /** Id of the first text box, which the "Story" label points at. */
  id: string;
  blocks: readonly EditorBlock[];
  onChange: (update: (blocks: readonly EditorBlock[]) => EditorBlock[]) => void;
  /** True while a photo is on its way to the server, so the form can wait for it. */
  uploading: boolean;
  onUploading: (uploading: boolean) => void;
  lang: Locale;
  strings: NewsroomStrings;
  invalid?: true;
  describedBy?: string;
}

async function upload(file: File): Promise<PhotoResult> {
  // Too-large files never reach the server: they would exceed the request limit.
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "imageFile" };
  const data = new FormData();
  data.set("photo", file);
  try {
    return await addStoryPhoto(data);
  } catch {
    // No connection, or the server refused the request.
    return { ok: false, error: "saveFailed" };
  }
}

/** The story's text, as boxes to type in with its photos between them. */
export function BodyEditor({ id, blocks, onChange, uploading, onUploading, lang, strings, invalid, describedBy }: BodyEditorProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  /** Where the next photo goes, read when it is added: a text box remembers its caret after losing focus. */
  const nextSpot = useRef<(() => PhotoSpot) | null>(null);
  const [error, setError] = useState<Extract<PhotoResult, { ok: false }>["error"] | null>(null);
  const hasPhotos = blocks.length > 1;

  const edit = (key: number, change: { text: string } | { caption: string }) =>
    onChange((current) => current.map((b) => (b.key === key ? ({ ...b, ...change } as EditorBlock) : b)));

  const addPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    onUploading(true);
    const result = await upload(file);
    // Lets the same file be chosen again.
    input.value = "";
    onUploading(false);
    if (!result.ok) return setError(result.error);
    const spot = nextSpot.current?.() ?? null;
    // Several photos in a row go in the order they were added.
    nextSpot.current = () => ({ after: result.src });
    onChange((current) => insertPhoto(current, spot, result.src));
  };

  return (
    <div className="space-y-3">
      {blocks.map((block, i) =>
        block.type === "photo" ? (
          <div key={block.key} className="flex flex-col gap-3 rounded-lg border border-white/10 bg-zinc-900 p-3 sm:flex-row">
            {/* eslint-disable-next-line @next/next/no-img-element -- the upload just made, served by our own route */}
            <img src={block.src} alt="" className="h-28 w-full shrink-0 rounded-md bg-black object-contain sm:w-40" />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
              <Input
                value={block.caption}
                onChange={(e) => edit(block.key, { caption: e.target.value })}
                maxLength={CAPTION_MAX}
                lang={lang}
                aria-label={strings.photoCaption}
                placeholder={strings.photoCaption}
                wrapperClassName="w-full"
              />
              <Button type="button" variant="ghost" size="sm" onClick={() => onChange((current) => removePhoto(current, block.key))} className="text-muted-foreground hover:bg-destructive/15 hover:text-red-300">
                <Trash2 aria-hidden />
                {strings.removePhoto}
              </Button>
            </div>
          </div>
        ) : (
          <Textarea
            key={block.key}
            id={i === 0 ? id : undefined}
            aria-label={i === 0 ? undefined : fill(strings.bodyPart, { n: String(i / 2 + 1) })}
            value={block.text}
            onChange={(e) => edit(block.key, { text: e.target.value })}
            onFocus={(e) => {
              const box = e.currentTarget;
              nextSpot.current = () => ({ key: block.key, offset: box.selectionStart });
            }}
            maxLength={LIMITS.body.max}
            lang={lang}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            placeholder={i === 0 ? undefined : strings.bodyContinue}
            className={cn("field-sizing-content", hasPhotos ? "min-h-20" : "min-h-72")}
          />
        ),
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={addPhoto} className="hidden" tabIndex={-1} aria-hidden />
        <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileInput.current?.click()}>
          {uploading ? <LoaderCircle className="animate-spin" aria-hidden /> : <ImagePlus aria-hidden />}
          {uploading ? strings.addingPhoto : strings.addPhoto}
        </Button>
        <span className="text-xs text-neutral-500">{strings.addPhotoHint}</span>
      </div>
      <p role="status" className={cn("text-sm font-medium text-red-400", !error && "sr-only")}>
        {error ? strings.errors[error] : ""}
      </p>
    </div>
  );
}
