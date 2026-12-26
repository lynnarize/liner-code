/*
  Liner's export skill: what a person pastes into a helper bot in Grok Bot, so it packs their bots into the one file Import bots
  reads (contracts/src/bot-kit.ts BotFileDoc, engine/src/bot-share.ts readBotDoc). Its shape is exact there, so what may be in the
  file is said here in full; a test reads the example back with the engine's own reader. Written by Liner for this alone.
*/
import { BOT_SHAPES, BOT_TINTS, IMPORT_BYTES_MAX, IMPORT_FILES_MAX } from "../../../../contracts/src/index.ts";

/** One bot in the file's shape, as the skill shows it. */
export const EXPORT_EXAMPLE = {
  liner: "bots",
  v: 1,
  from: "Grok Bot",
  bots: [
    {
      name: "Scout",
      face: { shape: "round", tint: "amber" },
      job: "What the bot is for and how it works, in its own instructions' words.",
      limit: "shows",
      skills: [{ name: "Weekly digest", when: "the week's news is asked for", text: "1. First step.\n2. Second step." }],
      routines: [
        { title: "Morning news", what: "What it does each time.", when: { kind: "daily", at: "07:30", days: [1, 2, 3, 4, 5] } },
        { title: "Look again", what: "What it does each time.", when: { kind: "every", minutes: 240 } },
      ],
      memory: ["One short fact it knows, in one sentence."],
      files: ["guide.md"],
      notes: ["The routine \"New mail\" starts on an email, so it can't move. Set it up again."],
    },
  ],
};

export const EXPORT_SKILL = `# Liner export

Pack the person's bots into one file that the Liner Code app can read. Work only when the person says "Export my bots for Liner".

1. List the person's bots by name. Ask which to export, and whether their files should come along. Wait for the answer.
2. For each bot chosen, read its instructions, its skills, its routines and what it remembers.
3. Write liner-bots.json in exactly this shape, with nothing added to it:

${JSON.stringify(EXPORT_EXAMPLE, null, 2)}

What goes in each part:
- shape is one of: ${BOT_SHAPES.join(", ")}. tint is one of: ${BOT_TINTS.join(", ")}. Take the nearest to the bot's picture.
- job: the bot's instructions, word for word, up to 24,000 characters.
- limit: "reads" when the bot only ever reads and answers, else "shows".
- skills: name (60 characters), when it is for (one line), and all of its text.
- routines: only those that run at a time or on a rhythm. daily takes a time as HH:MM and days from 0 (Sunday) to 6; leave days out for every day. every takes 60 to 1440 minutes. For any other routine write a sentence in notes.
- memory: up to 60 short facts, one sentence each. Never copy messages or conversations.
- files: names only, and only if the person said yes. Leave out memory, files or notes when there is nothing for them.

4. Never write a key, a password, a token or a sign-in anywhere in the file. If an instruction holds one, leave that line out and say so in notes, with the key's name and never its value.
5. Make liner-bots-<today's date>.zip with liner-bots.json at its top and each bot's files under files/1/, files/2/ and so on, in the order of the bots. No folders above that, no other archive in it, at most 200 files and 20 MB.
6. Give the person the .zip to download, and tell them to choose it in Liner Code, under Import bots, Grok Bot.
`;

/** What the helper is called in Grok Bot, and what the person says to it: the same words here, in the skill and in the pop-up. */
export const EXPORT_HELPER = "Liner export";
export const EXPORT_ASK = "Export my bots for Liner";
/**
  Show me how, beside Copy the skill: the whole way, one press or answer a line. What it says of the file is what the engine's
  reader does with one (engine/src/bot-import.ts, bot-zip.ts), and a test holds the two together. Of Grok Bot it names only what
  the person does there, not where its buttons are.
*/
export const EXPORT_HOW: { name: string; line: string }[] = [
  { name: "Make a new bot in Grok Bot", line: `Call it ${EXPORT_HELPER}. It only packs the file, so you can delete it afterwards.` },
  { name: "Give it the skill", line: "Press Copy the skill here, then paste it there as the new bot's instructions." },
  { name: "Ask it for the file", line: `Say “${EXPORT_ASK}”, then answer which bots, and whether their files come along.` },
  { name: "Download the .zip and leave it packed", line: "If your browser unpacked it, choose liner-bots.json instead: the bots still come, without their files." },
  { name: "If Liner won't take it", line: `It says why. A file with another archive or a .env in it, over ${IMPORT_FILES_MAX} files or over ${IMPORT_BYTES_MAX / 1_000_000} MB, is refused whole. Tell the helper what Liner said and ask for the file again.` },
];
