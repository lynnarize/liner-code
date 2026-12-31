/*
  Liner Code's tools as an MCP server on stdio, started by an agent tool for one session (mcp-server.ts has what it says and does). It
  runs on its own, so it imports nothing else from the engine.
*/
import { createInterface } from "node:readline";
import { linerServer } from "./mcp-server.ts";

const server = linerServer(process.env, (m) => void process.stdout.write(`${JSON.stringify(m)}\n`));

createInterface({ input: process.stdin }).on("line", (line) => {
  let m: Parameters<typeof server.hear>[0];
  try {
    m = JSON.parse(line) as typeof m;
  } catch {
    return;
  }
  server.hear(m);
});
