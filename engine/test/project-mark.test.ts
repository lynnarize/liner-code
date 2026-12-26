/*
  A project's mark is one choice (ui/src/app/project-mark.ts): the sidebar, Home's project chip and the session's header show the
  folder by default, its initials or nothing, and follow a change at once. Run with `node --test engine/test/project-mark.test.ts`.
*/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PROJECT_LOOK_KEY, projectLook } from "../../ui/src/app/project-mark.ts";

const read = (f: string) => readFileSync(new URL(`../../ui/src/app/${f}`, import.meta.url), "utf8");
const kept = (first?: string) => {
  const m = new Map(first === undefined ? [] : [["lc:sb-tile", first]]);
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

test("A project shows a folder in its own colour until Initials or None is picked, a choice kept from before stands under its old key, and anything else kept reads as the folder", () => {
  // The folder for everyone who never chose (the owner, 2026-12-25: "keep our the folder icon and name folder color"); it was nothing for three days.
  assert.equal(PROJECT_LOOK_KEY, "lc:sb-tile");
  assert.equal(projectLook(() => kept()).get(), "folder");
  assert.equal(projectLook(() => kept("letters")).get(), "letters");
  assert.equal(projectLook(() => kept("none")).get(), "none");
  assert.equal(projectLook(() => kept("folder")).get(), "folder");
  assert.equal(projectLook(() => kept("sideways")).get(), "folder");
  const shut = projectLook(() => {
    throw new Error("storage is blocked");
  });
  assert.equal(shut.get(), "folder");
  shut.set("letters");
  assert.equal(shut.get(), "letters", "it lasts until the window closes");
});

test("Picking another mark in the sidebar's Look is kept and reaches Home's chip at once", () => {
  const s = kept();
  const look = projectLook(() => s);
  let heard = 0;
  const off = look.on(() => heard++);
  look.set("letters");
  assert.equal(look.get(), "letters");
  assert.equal(s.m.get("lc:sb-tile"), "letters");
  assert.equal(heard, 1);
  off();
  look.set("folder");
  assert.equal(heard, 1);
  // The places that draw a project's mark read that one choice, and none draws it by a rule of its own. The session's header has
  // the project's name alone since the redesign (2026-12-22).
  for (const [file, at] of [["Home.tsx", "lc-home-tile"]] as const) {
    const src = read(file);
    assert.match(src, new RegExp(`<ProjectMark id=\\{project\\.id\\} name=\\{project\\.name\\} className="${at}"`), file);
    assert.doesNotMatch(src, new RegExp(`<span className="${at}"`), `${file} still draws letters of its own`);
  }
  const mark = read("ProjectMark.tsx");
  assert.match(mark, /if \(now === "none"\) return null;/);
  assert.match(mark, /if \(now === "folder"\)[\s\S]{0,160}open \? <I\.folderOpen size=\{16\} \/> : <I\.folder size=\{16\} \/>/);
  assert.match(read("Sidebar.tsx"), /const tiles = useProjectLook\(\);/);
});
