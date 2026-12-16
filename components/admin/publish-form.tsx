"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CheckCircle2, Eye, ImagePlus, LoaderCircle, Save } from "lucide-react";
import { publishStory, updateStory } from "@/app/admin/actions";
import { saveDraft } from "@/app/admin/draft-actions";
import { BodyEditor } from "@/components/admin/body-editor";
import { EditionMetas } from "@/components/admin/edition-metas";
import { StoryPreview } from "@/components/admin/story-preview";
import { NewsImage } from "@/components/news/client-bits";
import { Input, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { BottomGradient, Label } from "@/components/ui/label";
import { formatClock } from "@/lib/format";
import { CATEGORIES, DEFAULT_LOCALE, fill, LANGUAGE_NAMES, LOCALES, localePath, type Category, type Locale } from "@/lib/i18n";
import { fromEditorBlocks, toEditorBlocks, type EditorBlock } from "@/lib/newsroom/body";
import { INITIAL_PUBLISH_STATE, type PublishState } from "@/lib/newsroom/form-state";
import { LIMITS, MAX_IMAGE_BYTES, type NewsroomDraft, type NewsroomPost, type PostField } from "@/lib/newsroom/schema";
import type { NewsroomStrings } from "@/lib/newsroom/strings";
import { customSlug, headlineSlug, slugWithId } from "@/lib/slug";
import { cn } from "@/lib/utils";

interface PublishFormProps {
  strings: NewsroomStrings;
  categoryLabels: Record<Category, string>;
  siteName: string;
  /** A published story to edit. Without one the form writes a new story. */
  story?: NewsroomPost;
  /** A draft to carry on with. */
  draft?: NewsroomDraft;
  /** The draft this page was opened for was published or deleted. */
  draftGone?: boolean;
}

type Intent = "publish" | "draft";

/**
 * The publish desk: status line on top, then the form. A new story gets a fresh
 * form after every publish; an edited one comes back with its saved text.
 * Saving a draft keeps the form as it is.
 */
export function PublishForm(props: PublishFormProps) {
  const { strings, story } = props;
  const [intent, setIntent] = useState<Intent>("publish");
  const submit = (prev: PublishState, { intent, data }: { intent: Intent; data: FormData }): Promise<PublishState> => {
    if (intent === "draft") return saveDraft(prev, data);
    return story ? updateStory(prev, data) : publishStory(prev, data);
  };
  const [state, dispatch, pending] = useActionState(submit, INITIAL_PUBLISH_STATE);
  const statusRef = useRef<HTMLDivElement>(null);

  // The button is at the end of a long form; bring the confirmation into view.
  useEffect(() => {
    if (state.status === "success") statusRef.current?.scrollIntoView({ block: "center" });
  }, [state]);

  return (
    <div>
      <div ref={statusRef} aria-live="polite" role="status">
        {props.draftGone && state.status === "idle" ? (
          <p className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-4 text-sm text-amber-100">{strings.draftGoneNote}</p>
        ) : null}
        {state.status === "success" ? (
          <div className="mb-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-start gap-2.5 font-medium text-emerald-100">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" aria-hidden />
                {fill(story ? strings.saved : strings.published, { title: state.title })}
              </p>
              <Link href={state.href} className="shrink-0 rounded-md bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-neutral-200">
                {strings.openStory}
              </Link>
            </div>
            <EditionMetas metas={state.metas} strings={strings} />
            <Link href={state.metaHref} className="mt-3 inline-block text-sm font-medium text-sky-300 hover:underline">
              {strings.metaEdit}
            </Link>
          </div>
        ) : null}
      </div>
      <StoryForm
        key={state.version}
        {...props}
        state={state}
        // A draft that has just been published is gone; the fresh form starts a new story.
        draft={state.status === "success" ? undefined : props.draft}
        pending={pending ? intent : null}
        onSubmit={(next, data) => {
          setIntent(next);
          startTransition(() => dispatch({ intent: next, data }));
        }}
      />
    </div>
  );
}

interface StoryFormProps extends PublishFormProps {
  state: PublishState;
  /** What is being saved right now, if anything. */
  pending: Intent | null;
  onSubmit: (intent: Intent, formData: FormData) => void;
}

function isHttps(value: string): boolean {
  return /^https:\/\/\S+$/.test(value.trim());
}

const pill =
  "block cursor-pointer rounded-lg border border-white/10 bg-zinc-900 px-4 py-2 text-sm font-medium text-neutral-300 transition hover:border-white/30 peer-checked:border-sky-400 peer-checked:bg-sky-500/15 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-sky-400";

function StoryForm({ strings, categoryLabels, siteName, story, draft, state, pending, onSubmit }: StoryFormProps) {
  const initial = story ?? draft;
  const formRef = useRef<HTMLFormElement>(null);
  const [lang, setLang] = useState<Locale>(initial?.lang ?? DEFAULT_LOCALE);
  const [category, setCategory] = useState<Category | "">(initial?.category ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [slug, setSlug] = useState(initial?.slug ?? "");
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [blocks, setBlocks] = useState<readonly EditorBlock[]>(() => toEditorBlocks(initial?.body ?? ""));
  const [author, setAuthor] = useState(initial?.author ?? "");
  const [uploading, setUploading] = useState(false);
  /** When the preview was opened, or null while it is closed. */
  const [previewedAt, setPreviewedAt] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoUrl, setPhotoUrl] = useState("");
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const fileUrlRef = useRef<string | null>(null);

  // Free the local photo preview when the form is replaced.
  useEffect(() => () => {
    if (fileUrlRef.current) URL.revokeObjectURL(fileUrlRef.current);
  }, []);

  const [photoTooBig, setPhotoTooBig] = useState(false);

  // The draft as last saved. After a save its photo is on the server, so the
  // photo fields start over; everything typed stays as it is.
  const [savedDraft, setSavedDraft] = useState(draft);
  const [photoFieldKey, setPhotoFieldKey] = useState(0);
  if (state.status === "draftSaved" && state.draft !== savedDraft) {
    setSavedDraft(state.draft);
    setPhotoFieldKey(photoFieldKey + 1);
    setFileUrl(null);
    setPhotoUrl("");
    setRemovePhoto(false);
  }
  const serverInvalid: Partial<Record<PostField, true>> = state.status === "error" ? state.fields : {};
  const invalid: Partial<Record<PostField, true>> = photoTooBig ? { ...serverInvalid, imageFile: true } : serverInvalid;
  const savedPhoto = (story ?? savedDraft)?.image ?? null;
  const currentPhoto = removePhoto ? null : savedPhoto;
  const body = fromEditorBlocks(blocks);
  const busy = pending !== null || uploading;
  const previewSrc = fileUrl ?? (isHttps(photoUrl) ? photoUrl.trim() : currentPhoto);

  const choosePhoto = (input: HTMLInputElement) => {
    if (fileUrlRef.current) URL.revokeObjectURL(fileUrlRef.current);
    const file = input.files?.[0];
    // Too-large files never reach the server: they would exceed the upload limit and lose the draft.
    const tooBig = Boolean(file && file.size > MAX_IMAGE_BYTES);
    if (tooBig) input.value = "";
    const next = file && file.size && !tooBig ? URL.createObjectURL(file) : null;
    fileUrlRef.current = next;
    setFileUrl(next);
    setPhotoTooBig(tooBig);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    // Submitting by hand keeps what was typed if the server sends the form back.
    event.preventDefault();
    send("publish");
  };

  const send = (intent: Intent) => {
    // A photo still on its way would be missing from the story.
    if (busy || !formRef.current) return;
    onSubmit(intent, new FormData(formRef.current));
  };

  const publishFromPreview = () => {
    setPreviewedAt(null);
    send("publish");
  };

  const publishLabel = story ? (pending ? strings.saving : strings.save) : pending === "publish" ? strings.publishing : strings.publish;

  const describe = (id: PostField, hint?: boolean) => cn(hint && `${id}-hint`, invalid[id] && `${id}-error`) || undefined;

  return (
    <div className="grid gap-8 lg:grid-cols-12">
      <form ref={formRef} onSubmit={submit} noValidate className="space-y-7 rounded-2xl border border-white/10 bg-neutral-900/60 p-5 sm:p-7 lg:col-span-7" aria-busy={pending !== null}>
        {story ? <input type="hidden" name="id" value={story.id} /> : null}
        {savedDraft ? <input type="hidden" name="draftId" value={savedDraft.id} /> : null}
        <input type="hidden" name="body" value={body} />
        <fieldset id="lang" tabIndex={-1} className="outline-none" aria-describedby={describe("lang", true)}>
          <legend className="text-sm font-medium text-white">{strings.language}</legend>
          <div className={cn("mt-3 grid grid-cols-3 gap-2 sm:max-w-md", invalid.lang && "rounded-lg ring-2 ring-red-500 ring-offset-4 ring-offset-neutral-900")}>
            {LOCALES.map((l) => (
              <label key={l} className="relative">
                <input type="radio" name="lang" value={l} checked={lang === l} onChange={() => setLang(l)} className="peer sr-only" />
                <span lang={l} className={cn(pill, "text-center")}>
                  {LANGUAGE_NAMES[l].native}
                </span>
              </label>
            ))}
          </div>
          <p id="lang-hint" className="mt-2 text-xs text-neutral-500">
            {strings.languageHint}
          </p>
          <FieldError id="lang" show={invalid.lang} strings={strings} />
        </fieldset>

        <fieldset id="category" tabIndex={-1} className="outline-none" aria-describedby={describe("category")}>
          <legend className="text-sm font-medium text-white">{strings.section}</legend>
          <div className={cn("mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4", invalid.category && "rounded-lg ring-2 ring-red-500 ring-offset-4 ring-offset-neutral-900")}>
            {CATEGORIES.map((c) => (
              <label key={c} className="relative">
                <input type="radio" name="category" value={c} checked={category === c} onChange={() => setCategory(c)} className="peer sr-only" />
                <span className={cn(pill, "text-center")}>{categoryLabels[c]}</span>
              </label>
            ))}
          </div>
          <FieldError id="category" show={invalid.category} strings={strings} />
        </fieldset>

        <Field id="title" label={strings.headline} count={`${title.length}/${LIMITS.title.max}`} strings={strings} invalid={invalid.title}>
          <Input
            id="title"
            name="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={LIMITS.title.max}
            lang={lang}
            aria-invalid={invalid.title}
            aria-describedby={describe("title")}
            className="h-11 text-base"
          />
        </Field>

        <Field id="slug" label={strings.slug} hint={strings.slugHint} count={`${slug.length}/${LIMITS.slug.max}`} strings={strings} invalid={invalid.slug}>
          <Input
            id="slug"
            name="slug"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            // Show what will really be saved: no spaces, capitals or symbols.
            onBlur={() => setSlug(customSlug(slug))}
            maxLength={LIMITS.slug.max}
            placeholder={headlineSlug(title)}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid.slug}
            aria-describedby={describe("slug", true)}
          />
          <p className="text-xs break-all text-neutral-400">
            {strings.slugPreview}{" "}
            <span className="text-sky-300">
              {localePath(lang, `/news/${slugWithId(customSlug(slug) || headlineSlug(title), story?.id ?? `(${strings.slugCode})`)}`)}
            </span>
          </p>
        </Field>

        <Field id="summary" label={strings.summary} hint={strings.summaryHint} count={`${summary.length}/${LIMITS.summary.max}`} strings={strings} invalid={invalid.summary}>
          <Textarea
            id="summary"
            name="summary"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            maxLength={LIMITS.summary.max}
            lang={lang}
            aria-invalid={invalid.summary}
            aria-describedby={describe("summary", true)}
          />
        </Field>

        <Field id="body" label={strings.body} hint={strings.bodyHint} strings={strings} invalid={invalid.body}>
          <BodyEditor
            id="body"
            blocks={blocks}
            onChange={setBlocks}
            uploading={uploading}
            onUploading={setUploading}
            lang={lang}
            strings={strings}
            invalid={invalid.body}
            describedBy={describe("body", true)}
          />
        </Field>

        <Field id="author" label={strings.author} strings={strings} invalid={invalid.author}>
          <Input
            id="author"
            name="author"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            maxLength={LIMITS.author.max}
            autoComplete="name"
            aria-invalid={invalid.author}
            aria-describedby={describe("author")}
            wrapperClassName="sm:max-w-sm"
          />
        </Field>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field id="imageFile" label={strings.photo} hint={strings.photoHint} strings={strings} invalid={invalid.imageFile}>
            <div className="flex items-center gap-2">
              <ImagePlus className="h-5 w-5 shrink-0 text-sky-400" aria-hidden />
              <Input
                key={photoFieldKey}
                id="imageFile"
                name="imageFile"
                type="file"
                // A save in progress takes the photo fields with it, then clears them.
                disabled={pending !== null}
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => choosePhoto(e.target)}
                aria-invalid={invalid.imageFile}
                aria-describedby={describe("imageFile", true)}
                wrapperClassName="w-full"
                className="cursor-pointer py-1.5"
              />
            </div>
          </Field>
          <Field id="imageUrl" label={strings.photoUrl} hint={strings.photoUrlHint} strings={strings} invalid={invalid.imageUrl}>
            <Input
              id="imageUrl"
              name="imageUrl"
              type="url"
              disabled={pending !== null}
              inputMode="url"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              maxLength={LIMITS.imageUrl.max}
              placeholder="https://"
              aria-invalid={invalid.imageUrl}
              aria-describedby={describe("imageUrl", true)}
            />
          </Field>
        </div>

        {savedPhoto ? (
          <div className="-mt-3 space-y-1">
            <p className="text-xs text-neutral-500">{strings.currentPhoto}</p>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-neutral-300">
              <input type="checkbox" name="removePhoto" disabled={pending !== null} checked={removePhoto} onChange={(e) => setRemovePhoto(e.target.checked)} className="h-4 w-4 accent-sky-500" />
              {strings.removePhoto}
            </label>
          </div>
        ) : null}

        <div className="space-y-4 border-t border-white/10 pt-6">
          <FormStatus state={state} strings={strings} />
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="submit"
              disabled={busy}
              className="group/btn relative block h-11 w-full rounded-md bg-gradient-to-br from-zinc-900 to-zinc-900 font-semibold text-white shadow-[0px_1px_0px_0px_#ffffff40_inset,0px_-1px_0px_0px_#ffffff40_inset] transition hover:from-zinc-800 disabled:cursor-wait disabled:opacity-70 sm:w-auto sm:px-10"
            >
              {publishLabel}
              <BottomGradient />
            </button>
            <Button type="button" variant="outline" size="lg" onClick={() => setPreviewedAt(new Date().toISOString())}>
              <Eye aria-hidden />
              {strings.previewOpen}
            </Button>
            {story ? null : (
              <Button type="button" variant="outline" size="lg" disabled={busy} onClick={() => send("draft")}>
                {pending === "draft" ? <LoaderCircle className="animate-spin" aria-hidden /> : <Save aria-hidden />}
                {pending === "draft" ? strings.saving : strings.saveDraft}
              </Button>
            )}
          </div>
        </div>
      </form>

      <aside className="lg:col-span-5" aria-label={strings.preview}>
        <div className="lg:sticky lg:top-24">
          <p className="text-sm font-medium text-white">{strings.preview}</p>
          <p className="text-xs text-neutral-500">{strings.previewNote}</p>
          <div className="mt-4 overflow-hidden rounded-2xl border border-white/10 bg-black p-3" lang={lang}>
            <NewsImage key={previewSrc ?? "none"} src={previewSrc} alt="" source={siteName} className="aspect-[16/10] rounded-xl" />
            <div className="p-2">
              <p className="mt-3 text-xs font-semibold tracking-wide text-sky-400 uppercase">{category ? categoryLabels[category] : strings.chooseSection}</p>
              <p className={cn("headline mt-1 text-2xl leading-tight text-zinc-100", !title && "text-zinc-600")}>{title || strings.previewEmpty}</p>
              {summary ? <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-zinc-400">{summary}</p> : null}
              <p className="mt-3 text-xs text-zinc-500">{siteName}</p>
            </div>
          </div>
        </div>
      </aside>

      <StoryPreview
        story={
          previewedAt
            ? { lang, category: category || null, title, summary, body, author, image: previewSrc, publishedAt: story?.publishedAt ?? previewedAt }
            : null
        }
        onClose={() => setPreviewedAt(null)}
        onPublish={publishFromPreview}
        publishLabel={publishLabel}
        note={story ? strings.previewUnsaved : strings.previewUnpublished}
        disabled={busy}
        strings={strings}
      />
    </div>
  );
}

/** Form order, so the list of problems reads from top to bottom. */
const FIELD_ORDER: readonly PostField[] = ["lang", "category", "title", "slug", "summary", "body", "author", "imageFile", "imageUrl"];

function goToField(id: PostField): void {
  const field = document.getElementById(id);
  field?.scrollIntoView({ block: "center" });
  field?.focus({ preventScroll: true });
}

/** What happened to the last save, next to the buttons that made it. */
function FormStatus({ state, strings }: { state: PublishState; strings: NewsroomStrings }) {
  const ref = useRef<HTMLDivElement>(null);

  // The list of problems can open below the edge of the screen.
  useEffect(() => {
    if (state.status === "error") ref.current?.scrollIntoView({ block: "nearest" });
  }, [state]);

  return (
    <div ref={ref} role="status" className="scroll-my-24">
      {state.status === "error" ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-red-200">
          <p className="font-medium">{strings.errors[state.message]}</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm empty:hidden">
            {FIELD_ORDER.filter((field) => state.fields[field]).map((field) => (
              <li key={field}>
                <button type="button" onClick={() => goToField(field)} className="text-left underline underline-offset-2 hover:text-white">
                  {strings.errors[field]}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {state.status === "draftSaved" ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-emerald-200">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-400" aria-hidden />
          {fill(strings.draftSaved, { time: formatClock(state.draft.updatedAt, "en") })}
          <Link href="/admin/drafts" className="font-medium text-sky-300 hover:underline">
            {strings.seeDrafts}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

interface FieldProps {
  id: PostField;
  label: string;
  hint?: string;
  count?: string;
  invalid?: true;
  strings: NewsroomStrings;
  children: ReactNode;
}

function Field({ id, label, hint, count, invalid, strings, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4">
        <Label htmlFor={id}>{label}</Label>
        {count ? <span className="text-xs text-neutral-500 tabular-nums">{count}</span> : null}
      </div>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-neutral-500">
          {hint}
        </p>
      ) : null}
      <FieldError id={id} show={invalid} strings={strings} />
    </div>
  );
}

function FieldError({ id, show, strings }: { id: PostField; show?: true; strings: NewsroomStrings }) {
  if (!show) return null;
  return (
    <p id={`${id}-error`} className="text-sm font-medium text-red-400">
      {strings.errors[id]}
    </p>
  );
}
