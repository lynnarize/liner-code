/*
  What the sidebar's thumbnail of a design is given to draw (Drawer.tsx docOf). Its frame runs nothing (sandbox="" stays
  empty), so a page's scripts are taken out before it gets them: left in, each one was refused, and every load of Liner
  Design printed that refusal in the console as an error. Pure, so it is checked without a page
  (engine/test/polish-faces.test.ts).
*/

/** The page with every <script> and its text taken out; one still open at the end is taken out to the end, as a browser would read it as script. */
export function noScripts(html: string) {
  return html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, "").replace(/<script\b[\s\S]*$/i, "");
}
