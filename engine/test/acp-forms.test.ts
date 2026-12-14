/*
  An ACP agent's form as the question card asks it, and the card's answers back as the form's content: several choices go as the
  list of their values, Antigravity's ask_question folds its "Other" field into the question and asks q1 to q12 in order.
  Run with `node --test engine/test/acp-forms.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { formContent, formFields, type FormSchema } from "../src/providers/acp.ts";
import { picked, pickedParts } from "../src/providers/picked.ts";

/** OpenCode's question tool: a choice of several, with a field for an answer of your own. */
const AREAS: FormSchema = {
  properties: {
    q1: { type: "array", title: "Areas", description: "Where?", items: { anyOf: [{ const: "hero", title: "Hero" }, { const: "footer", title: "Footer" }, { const: "nav", title: "Nav, top" }] } },
    q1_custom: { type: "string", title: "Areas (other)", description: "Add your own answer" },
  },
};

test("Several choices on an ACP form go back as the list of their values, not as one joined string", () => {
  const fields = formFields("Questions", AREAS);
  assert.deepEqual(formContent(fields, { "Where?": "Hero, Footer" }), { q1: ["hero", "footer"] });
  assert.deepEqual(formContent(fields, { "Where?": "Nav, top, Hero" }), { q1: ["nav", "hero"] }, "a label that holds a comma is still one choice");
});

test("Your own words beside several choices go in the form's field for them, and the choices stay a list", () => {
  const fields = formFields("Questions", AREAS);
  assert.deepEqual(formContent(fields, { "Where?": "Hero, the sidebar too" }), { q1: ["hero"], q1_custom: "the sidebar too" });
  assert.deepEqual(formContent(fields, { "Where?": "the sidebar" }), { q1_custom: "the sidebar" });
  const plain = formFields("Questions", { properties: { q1: AREAS.properties!.q1 } });
  assert.deepEqual(formContent(plain, { "Where?": "Footer, the sidebar" }), { q1: ["footer", "the sidebar"] }, "with no field for them, your words are one more item");
});

/** Antigravity's ask_question: questions q1 to q12, each a choice by number with an "Other" field, its keys in text order. */
function askQuestion(n: number): FormSchema {
  const keys = Array.from({ length: n }, (_, i) => `q${i + 1}`).sort();
  return { properties: Object.fromEntries(keys.flatMap((k) => [[k, { type: "string", title: `Question ${k}?`, oneOf: [{ const: "1", title: "Yes" }, { const: "2", title: "No" }] }], [`${k}_other`, { type: "string", title: "Other" }]])) };
}

test("Antigravity's questions are asked in number order, q10 after q9, with its Other field as the card's own answer", () => {
  const fields = formFields(`Answer 12 questions`, askQuestion(12));
  assert.deepEqual(fields.map((f) => f.key), ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11", "q12"]);
  assert.equal(fields[1].question.question, "Question q2?");
  assert.deepEqual(formContent(fields, { "Question q1?": "No", "Question q10?": "Only on Fridays" }), { q1: "2", q10_other: "Only on Fridays" });
});

test("A form whose keys aren't all numbered questions keeps the order the agent sent", () => {
  const fields = formFields("Questions", { properties: { zeta: { type: "string", title: "Zeta" }, q2: { type: "string", title: "Two" }, alpha: { type: "string", title: "Alpha" } } });
  assert.deepEqual(fields.map((f) => f.key), ["zeta", "q2", "alpha"]);
});

test("The card's line of labels is split the same way for every driver that takes several choices", () => {
  const value = new Map([["Hero", "hero"], ["Nav, top", "nav"]]);
  assert.deepEqual(pickedParts("Hero, Nav, top, mine, too", value), { values: ["hero", "nav"], mine: "mine, too" });
  assert.deepEqual(picked("Hero, Nav, top, mine", value), ["hero", "nav", "mine"]);
});
