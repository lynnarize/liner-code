/*
  Which calls post something for everybody to read, so that a card can say so of the ask as a whole: such a post names nobody, and a card
  that can't say who gets something has no yes on the phone (ui/src/phone/plain.ts). Known by the app and the tool's whole name, from the
  list below, and never by what a bot or Composio says of it. Data and one plain function, tried in apps-public.test.ts.

  A tool is on it with every field it may be given here and what that one may hold. A call with any other field, or another value, is no
  public post: it may be for fewer, name somebody, answer somebody, or carry what the card can't show. It stays as it was then, a no from
  the phone and the yes on the Mac. So does whatever isn't on the list, and a field an app adds later.

  Not on it, and why:
  - Instagram: a post is made in one call and published by another, which names it by a number alone. Its card would show nothing of it.
  - Facebook, Reddit and Pinterest: each call names a page, a subreddit or a board by its name or number, which may be another than the person thinks of, and a board may be secret.
  - A quote, an answer to somebody, a post that shows in a second app as well, and pictures that are named by a number of the app's own.
  - Bluesky and Mastodon: Composio has no tools for them, so there are no names to know.
*/

/** What a field may hold. `words`: what is read on the card as it is. `media`: pictures or videos, each by a name (mediaOf). `any`: a switch that changes nothing of who sees it. Else the one value it must have; `need`: it has to be there, as what the app does without it isn't known. */
type May = "words" | "media" | "any" | { is: unknown; need?: true } | { like: RegExp; need?: true };
const no: May = { is: false };
const must = (is: unknown): May => ({ is, need: true });
const PUBLIC_POSTS: Record<string, Record<string, Record<string, May>>> = {
  twitter: {
    TWITTER_CREATION_OF_A_POST: { text: "words", poll_options: "words", poll_duration_minutes: "words", nullcast: no, for_super_followers_only: no },
  },
  linkedin: {
    // As the person. A company's page is a page, and named by a number.
    LINKEDIN_CREATE_LINKED_IN_POST: { author: { like: /^urn:li:person:[\w-]{1,80}$/, need: true }, commentary: "words", images: "media", visibility: must("PUBLIC"), lifecycleState: { is: "PUBLISHED" }, isReshareDisabledByAuthor: no },
  },
  threads: {
    THREADS_CREATE_POST: { media_type: { like: /^(?:TEXT|IMAGE|VIDEO)$/ }, text: "words", user_id: { is: "me" }, alt_text: "words", image_url: "media", video_url: "media", topic_tag: "words", poll_options: "words", link_attachment: "words", reply_control: { is: "everyone" }, tag_location: no, is_ghost_post: no, is_spoiler_media: no, enable_reply_approvals: no },
  },
  youtube: {
    YOUTUBE_UPLOAD_VIDEO: { title: "words", description: "words", tags: "words", categoryId: "words", privacyStatus: must("public"), videoFilePath: "media" },
    YOUTUBE_MULTIPART_UPLOAD_VIDEO: { title: "words", description: "words", tags: "words", categoryId: "words", privacyStatus: must("public"), videoFile: "media" },
  },
  tiktok: {
    TIKTOK_PUBLISH_VIDEO: { video_url: "media", caption: "words", privacy_level: must("PUBLIC_TO_EVERYONE"), is_aigc: "any", disable_duet: "any", disable_stitch: "any", disable_comment: "any", brand_content_toggle: "any", brand_organic_toggle: "any", video_cover_timestamp_ms: "words" },
    TIKTOK_UPLOAD_VIDEO: { file_to_upload: "media", publish: must(true), caption: "words", privacy_level: must("PUBLIC_TO_EVERYONE"), is_aigc: "any", disable_duet: "any", disable_stitch: "any", disable_comment: "any", brand_content_toggle: "any", brand_organic_toggle: "any", video_cover_timestamp_ms: "words" },
    TIKTOK_POST_PHOTO: { photo_images: "media", photo_cover_index: "words", post_mode: must("DIRECT_POST"), title: "words", description: "words", privacy_level: must("PUBLIC_TO_EVERYONE"), auto_add_music: "any", disable_comment: "any", brand_content_toggle: "any", brand_organic_toggle: "any" },
  },
};

const nothing = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const readable = (v: unknown) => typeof v === "string" || typeof v === "number" || (Array.isArray(v) && v.every((x) => typeof x === "string" || typeof x === "number"));

/** What each picture or video is called, whole, or undefined where one of them has no name that says which it is. By its address on the web, which is all of it, or as a file the app was given: its name, and that it is kept under that very name, as only that part of it is what goes out. */
export function mediaOf(v: unknown): string[] | undefined {
  const all = (Array.isArray(v) ? v : [v]).map((x): string | undefined => {
    if (typeof x === "string") {
      const u = /^[\x21-\x7e]{1,300}$/.test(x) ? URL.parse(x) : null;
      return u && (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? x : undefined;
    }
    const { name, mimetype, s3key, ...more } = (x ?? {}) as Record<string, unknown>;
    if (typeof name !== "string" || typeof mimetype !== "string" || typeof s3key !== "string" || Object.keys(more).length) return undefined;
    return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()-]{0,119}$/u.test(name) && /^(?:image|video)\/[\w.+-]+$/.test(mimetype) && s3key.split("/").at(-1) === name ? name : undefined;
  });
  return all.every((x) => x !== undefined) ? all : undefined;
}

/** Whether a call posts for everybody to read, and the pictures or videos that go with it by name. Undefined where that isn't sure. */
export function publicPost(tool: string, app: string, input: unknown): { media: string[] } | undefined {
  const tools = Object.hasOwn(PUBLIC_POSTS, app) ? PUBLIC_POSTS[app] : undefined;
  const may = tools && Object.hasOwn(tools, tool) ? tools[tool] : undefined;
  if (!may || !input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const given = input as Record<string, unknown>;
  const media: string[] = [];
  let says = false;
  for (const [k, v] of Object.entries(given)) {
    // An empty one says nothing, whatever it is called.
    if (nothing(v)) continue;
    if (!Object.hasOwn(may, k)) return undefined;
    const is = may[k];
    if (is === "words") {
      if (!readable(v)) return undefined;
      says = true;
    } else if (is === "media") {
      const names = mediaOf(v);
      if (!names) return undefined;
      media.push(...names);
    } else if (is === "any") {
      if (typeof v !== "boolean") return undefined;
    } else if ("is" in is ? v !== is.is : typeof v !== "string" || !is.like.test(v)) return undefined;
  }
  if (Object.entries(may).some(([k, is]) => typeof is === "object" && is.need && nothing(given[k]))) return undefined;
  return says || media.length ? { media } : undefined;
}
