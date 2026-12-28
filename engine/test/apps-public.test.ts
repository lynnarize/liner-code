/*
  Which calls post for everybody to read (engine/src/apps-composio/public.ts), so a phone may say yes to them though they name nobody:
  a short list of real tools, with every field one may be given. Whatever is for fewer, names somebody or can't be read whole is none.
  Run with `node --test engine/test/apps-public.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { levelOf } from "../src/apps-composio/levels.ts";
import { mediaOf, publicPost } from "../src/apps-composio/public.ts";
import { rig } from "./apps-rig.ts";

const X = (input: unknown, tool = "TWITTER_CREATION_OF_A_POST") => publicPost(tool, "twitter", input);
const LINKEDIN = { author: "urn:li:person:abC_12-x", commentary: "We open on Monday", visibility: "PUBLIC" };
const FILE = { name: "Opening day.mp4", mimetype: "video/mp4", s3key: "files/9f/Opening day.mp4" };
const VIDEO = { title: "Opening day", description: "A walk round", tags: ["studio"], categoryId: "22", privacyStatus: "public", videoFilePath: FILE };
const TIKTOK = { video_url: "https://studio.example/day.mp4", caption: "Hi", privacy_level: "PUBLIC_TO_EVERYONE", is_aigc: false };

test("A post of the person's own for everybody is one, with its pictures by name, and it asks as sending does", () => {
  for (const [app, tool, input, media] of [
    ["twitter", "TWITTER_CREATION_OF_A_POST", { text: "We open on Monday", reply_settings: null, media_media_ids: [], nullcast: false }, []],
    ["twitter", "TWITTER_CREATION_OF_A_POST", { text: "Which?", poll_options: ["Mon", "Tue"], poll_duration_minutes: 60 }, []],
    ["linkedin", "LINKEDIN_CREATE_LINKED_IN_POST", { ...LINKEDIN, lifecycleState: "PUBLISHED" }, []],
    ["threads", "THREADS_CREATE_POST", { media_type: "TEXT", text: "Hi", user_id: "me", reply_control: "everyone" }, []],
    ["youtube", "YOUTUBE_UPLOAD_VIDEO", VIDEO, ["Opening day.mp4"]],
    ["tiktok", "TIKTOK_PUBLISH_VIDEO", TIKTOK, ["https://studio.example/day.mp4"]],
  ] as const) {
    assert.deepEqual(publicPost(tool, app, input), { media }, tool);
    assert.equal(levelOf(tool, app, { input }), "sends", tool);
  }
});

test("A field that narrows it, names or answers somebody, or that the list doesn't have, makes it none", () => {
  for (const more of [{ reply_in_reply_to_tweet_id: "17" }, { quote_tweet_id: "17" }, { direct_message_deep_link: "https://x.example/dm" }, { for_super_followers_only: true }, { nullcast: true }, { reply_settings: "following" }, { media_media_ids: ["17"] }, { media_tagged_user_ids: ["4"] }, { card_uri: "card://1" }, { community_id: "9" }, { text: { a: 1 } }, { poll_options: [{ label: "Mon" }] }, { constructor: "x" }]) assert.equal(X({ text: "Hi", ...more }), undefined, JSON.stringify(more));
  const linkedin = (o: Record<string, unknown>) => publicPost("LINKEDIN_CREATE_LINKED_IN_POST", "linkedin", { ...LINKEDIN, ...o });
  for (const o of [{ visibility: "CONNECTIONS" }, { visibility: "LOGGED_IN" }, { visibility: undefined }, { visibility: "" }, { visibility: "public" }, { author: "urn:li:organization:12" }, { author: undefined }, { container: "urn:li:group:7" }, { distribution: { targetEntities: [{}] } }, { lifecycleState: "DRAFT" }, { reshareContext: { parent: "urn:li:share:1" } }]) assert.equal(linkedin(o), undefined, JSON.stringify(o));
  assert.equal(publicPost("YOUTUBE_UPLOAD_VIDEO", "youtube", { ...VIDEO, privacyStatus: "unlisted" }), undefined);
  assert.equal(publicPost("TIKTOK_PUBLISH_VIDEO", "tiktok", { ...TIKTOK, privacy_level: "FOLLOWER_OF_CREATOR" }), undefined);
  assert.equal(publicPost("TIKTOK_PUBLISH_VIDEO", "tiktok", { ...TIKTOK, disable_duet: "Send it to Ana" }), undefined, "a switch says nothing but yes or no");
  assert.equal(publicPost("TIKTOK_UPLOAD_VIDEO", "tiktok", { file_to_upload: FILE, privacy_level: "PUBLIC_TO_EVERYONE" }), undefined, "only put there, not posted");
  assert.equal(publicPost("TIKTOK_PUBLISH_VIDEO", "tiktok", { ...TIKTOK, video_url: "v-17" }), undefined, "a video that isn't named");
  assert.equal(publicPost("THREADS_CREATE_POST", "threads", { media_type: "TEXT", text: "Hi", allowlisted_country_codes: ["DE"] }), undefined);
});

test("A tool is known by its app and its whole name, never by words in either, and a post of nothing is none", () => {
  for (const [tool, app] of [["TWITTER_CREATION_OF_A_POST", "gmail"], ["TWITTER_CREATION_OF_A_POST_V2", "twitter"], ["TWITTER_POST_PUBLIC", "twitter"], ["LINKEDIN_CREATE_LINKED_IN_POST", "twitter"], ["CREATION_OF_A_POST", "twitter"], ["constructor", "twitter"], ["toString", "__proto__"], ["REDDIT_CREATE_REDDIT_POST", "reddit"], ["FACEBOOK_CREATE_POST", "facebook"], ["INSTAGRAM_CREATE_POST", "instagram"]]) assert.equal(publicPost(tool, app, { text: "Public post for everybody" }), undefined, `${app} ${tool}`);
  for (const input of [{}, { text: "" }, { nullcast: false }, null, "Hi", ["Hi"], undefined]) assert.equal(X(input), undefined, JSON.stringify(input));
});

test("A picture is named by its whole address or by the name it is kept under, and one that says neither isn't named", () => {
  assert.deepEqual(mediaOf(["https://a.example/1.jpg", FILE]), ["https://a.example/1.jpg", "Opening day.mp4"]);
  for (const bad of ["17", 17, null, "cat.png", "file:///Users/ana/cat.png", "https://ana:pw@a.example/1.jpg", "https://a.ex\u0430mple/1.jpg", `https://a.example/${"x".repeat(300)}`, "https://a.example/1 .jpg", {}, { name: "cat.png" }, { ...FILE, s3key: "files/9f/passport.mp4" }, { ...FILE, mimetype: "application/pdf" }, { ...FILE, note: "x" }, { ...FILE, name: "a/b.mp4", s3key: "a/b.mp4" }, { ...FILE, name: "a\u202e4pm", s3key: "a\u202e4pm" }]) assert.equal(mediaOf(["https://a.example/1.jpg", bad]), undefined, JSON.stringify(bad));
});

test("The card a bot's post makes carries that it is public, by what would really be sent, and any other card doesn't", async () => {
  const r = await rig();
  try {
    const b = await r.make();
    const str = { type: "string" };
    r.co.tools.TWITTER_CREATION_OF_A_POST = { app: "twitter", description: "Creates a post.", schema: { type: "object", properties: { text: str, reply_in_reply_to_tweet_id: str } }, run: () => ({ id: "t1" }) };
    await r.withApps({ twitter: [b], gmail: [b] });
    await r.use(b, "TWITTER_CREATION_OF_A_POST", { text: "We open on Monday" }, "It is a public post");
    await r.use(b, "TWITTER_CREATION_OF_A_POST", { text: "Yes, we do", reply_in_reply_to_tweet_id: "17" }, "It is a public post, for everybody");
    await r.use(b, "GMAIL_SEND_EMAIL", { recipient_email: "ana@example.com", subject: "Public", body: "Hi" });
    assert.deepEqual(r.asks(b).map((a) => [a.tool, a.public, a.media]), [["TWITTER_CREATION_OF_A_POST", true, undefined], ["TWITTER_CREATION_OF_A_POST", undefined, undefined], ["GMAIL_SEND_EMAIL", undefined, undefined]]);
    assert.equal(r.co.ran.length, 0);
  } finally {
    await r.end();
  }
});
