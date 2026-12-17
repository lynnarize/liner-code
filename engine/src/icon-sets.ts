import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkIconSet, iconLimits, iconName, iconPrompt, iconReply, iconSvg, plainWay, splitModel, type FrameOp, type IconBrief, type IconLocation, type IconSource } from "../../contracts/src/index.ts";
import { designDir, inDesign, lookFile, peekFrame, revOf, writeWhole, type DesignCtx, type DesignRpc } from "./canvas.ts";
import { applyOps, attr, byId, outline, parse } from "./canvas-html.ts";
import type { Runtime } from "./runtime.ts";

const filename = /^icons-([a-f0-9]{32})\.json$/;
function folder(ctx: DesignCtx, loc: IconLocation) {
  const cwd = ctx.folder(loc.cwd);
  lookFile(cwd, loc.file);
  return designDir(cwd, loc.file);
}

function pathFor(dir: string, id: string) {
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) throw new Error("Choose an icon set from this design.");
  return inDesign(dir, `assets/icons-${id}.json`);
}

function read(dir: string, id: string): IconSource {
  const path = pathFor(dir, id);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > iconLimits.bytes) throw new Error("This icon set is missing or larger than 2 MB.");
  const text = readFileSync(path, "utf8");
  return { id, rev: revOf(text), set: checkIconSet(JSON.parse(text)) };
}

type Models = Pick<Runtime, "plain" | "quiet" | "providerInfo">;
export async function drawIcons(rt: Models, ctx: DesignCtx, model: string, brief: IconBrief, signal: AbortSignal) {
  const ref = splitModel(model);
  const p = rt.providerInfo.find((x) => x.id === ref.provider);
  if (!p?.available || !p.adapter || p.signedIn === false || p.id === "demo" || !p.models.some((m) => m.id === ref.model)) throw new Error("Choose a signed-in model from Agent tools.");
  const prompt = iconPrompt(brief);
  const as = "design-icons";
  const plain = plainWay(ref.provider, ctx.store.settings);
  // Never run an auxiliary agent in the project's folder. The usual read-only adapter restrictions still apply.
  const cwd = plain ? undefined : mkdtempSync(join(tmpdir(), "liner-icons-"));
  try {
    const text = cwd ? await rt.quiet("", model, cwd, prompt, signal, as, 180000, true) : await rt.plain(model, { prompt, signal, as });
    signal.throwIfAborted();
    return iconReply(text, brief.subjects, brief.idea ? brief.description : undefined);
  } finally {
    if (cwd) {
      try { rmdirSync(cwd); } catch { /* Leave anything the tool created alone. */ }
    }
  }
}

export function rpc(design: () => DesignCtx, rt: Models): DesignRpc<"icons.list" | "icons.read" | "icons.save" | "icons.draw" | "icons.stop" | "icons.preview"> {
  const running = new Map<string, AbortController>();
  let listening = false;
  return {
    "icons.preview": (args) => {
      const cwd = design().folder(args.cwd);
      const { html, rev } = peekFrame(cwd, args.file, args.frame);
      if (rev !== args.base) throw new Error("The frame changed. Select it again.");
      const target = args.node || outline(html)?.id;
      const el = target && byId(parse(html), target);
      if (!target || !el || !/^[a-z0-9_-]+$/i.test(target)) throw new Error("Pick a layer in a drawn frame.");
      const replace = el.tag === "svg";
      const layer = replace ? target : "icon" + randomUUID().replaceAll("-", "");
      let svg = iconSvg(args.drawing, args.style, args.size).replace("<svg ", `<svg data-l="${layer}" data-name="${iconName(args.drawing.id)}" `);
      if (replace) {
        // Keep the old layer's layout and accessible name. Drop event handlers and all original artwork.
        const keep: string[] = [];
        for (const key of ["width", "height", "class", "style", "role", "aria-hidden", "aria-label", "aria-labelledby", "aria-describedby"]) {
          const value = attr(el, key)?.value;
          if (value === undefined) continue;
          if (key.startsWith("aria-")) svg = svg.replace(' aria-hidden="true"', "");
          svg = svg.replace(new RegExp(' ' + key + '="[^"]*"'), "");
          keep.push(key + '="' + value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;") + '"');
        }
        svg = svg.replace("<svg ", () => "<svg " + keep.join(" ") + " ");
      } else if (!/^(body|div|section|main|article|aside|nav|header|footer|button|a|span|li|label|figure|form|p|h[1-6])$/.test(el.tag)) {
        throw new Error("Choose a container or an SVG to replace.");
      }
      const op: FrameOp = replace ? { id: target, html: svg } : { into: target, insert: svg };
      return { html: applyOps(html, [op]).html, op, layer };
    },
    "icons.list": (args) => {
      const dir = folder(design(), args);
      const assets = inDesign(dir, "assets");
      if (!lstatSync(assets, { throwIfNoEntry: false })?.isDirectory()) return [];
      return readdirSync(assets).filter((n) => filename.test(n)).map((n) => {
        const id = filename.exec(n)![1];
        try {
          const { set } = read(dir, id);
          return { id, title: set.title, count: set.icons.length };
        } catch {
          return { id, title: n, count: 0, error: "This icon set can’t be read." };
        }
      }).sort((a, b) => a.title.localeCompare(b.title));
    },
    "icons.read": (args) => read(folder(design(), args), args.id),
    "icons.save": (args) => {
      const ctx = design();
      const dir = folder(ctx, args);
      const set = checkIconSet(args.set);
      const text = JSON.stringify(set) + "\n";
      if (Buffer.byteLength(text) > iconLimits.bytes) throw new Error("Start another set. This one would exceed 2 MB.");
      const id = args.previous ? args.previous.id : randomUUID().replaceAll("-", "");
      const path = pathFor(dir, id);
      // No await between the revision check and atomic replacement, including requests from other windows.
      if (args.previous ? read(dir, id).rev !== args.previous.rev : lstatSync(path, { throwIfNoEntry: false })) throw new Error("This set changed. Reopen it to review the latest version.");
      mkdirSync(inDesign(dir, "assets"), { recursive: true });
      writeWhole(path, text);
      return { id, rev: revOf(text), set };
    },
    "icons.draw": async (args) => {
      const ctx = design();
      folder(ctx, args);
      if (!listening) {
        listening = true;
        ctx.onClose(() => { for (const ctl of running.values()) ctl.abort(); });
      }
      if (!args.call || running.has(args.call) || running.size >= 4) throw new Error("Wait for an icon request to finish.");
      const ctl = new AbortController();
      running.set(args.call, ctl);
      const timer = setTimeout(() => ctl.abort(), 180000);
      try {
        return await drawIcons(rt, ctx, args.model, args.brief, ctl.signal);
      } catch (e) {
        if (ctl.signal.aborted) throw new Error("The icon request stopped or timed out.");
        throw e;
      } finally {
        clearTimeout(timer);
        running.delete(args.call);
      }
    },
    "icons.stop": ({ call }) => {
      running.get(call)?.abort();
      return null;
    },
  };
}
