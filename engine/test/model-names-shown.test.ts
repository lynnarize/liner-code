/*
  What a model is called when its tool gives only an id (ui/src/app/modelName.ts): the id's words in their makers'
  spelling, and a name given in words left alone. Run with `node --test engine/test/model-names-shown.test.ts`.
*/
import assert from "node:assert/strict";
import { test } from "node:test";
import { readable, shownName } from "../../ui/src/app/modelName.ts";

test("A model a tool names by a bare id is shown in its maker's spelling, not as the id", () => {
  // The chip under the message box read "glm-5.4": only an id with a maker before a slash was made readable.
  assert.equal(shownName("glm-5.4"), "GLM 5.4");
  assert.equal(shownName("gpt-6.1-codex"), "GPT-6.1 Codex");
  assert.equal(shownName("deepseek-v4.1-flash"), "DeepSeek V4.1 Flash");
  assert.equal(shownName("gemini-3.5-flash-lite"), "Gemini 3.5 Flash Lite");
  assert.equal(shownName("kimi-k2"), "Kimi K2");
  assert.equal(shownName("gpt-oss-120b"), "GPT OSS 120B");
  assert.equal(shownName("auto"), "Auto");
});

test("An id with its maker before a slash still reads as the model alone", () => {
  assert.equal(shownName("deepseek/deepseek-v4.1-flash"), "DeepSeek V4.1 Flash");
  assert.equal(shownName("openai/gpt-6.1-sol"), "GPT-6.1 Sol");
  assert.equal(shownName("z-ai/glm-5.3"), "GLM 5.3");
});

test("A version written with hyphens reads with a point, and a date stays a date", () => {
  assert.equal(readable("anthropic/claude-sonnet-5-5"), "Claude Sonnet 5.5");
  assert.equal(readable("gemini-2-5-pro"), "Gemini 2.5 Pro");
  assert.equal(readable("claude-opus-5-20260514"), "Claude Opus 5 20260514");
  assert.equal(readable("grok-code-fast-1"), "Grok Code Fast 1");
});

test("A name a tool gives in words is shown as given, and OpenAI's o-series keeps its small o", () => {
  assert.equal(shownName("Opus 5.5"), "Opus 5.5");
  assert.equal(shownName("GLM-5.3"), "GLM-5.3");
  assert.equal(shownName("Gemini 4 Carbon"), "Gemini 4 Carbon");
  assert.equal(shownName("gpt-6.1 (preview)"), "gpt-6.1 (preview)");
  assert.equal(shownName("o3"), "o3");
  assert.equal(shownName("o4-mini"), "o4-mini");
});
