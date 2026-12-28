/*
  Another tool's SQLite database, only ever read. node:sqlite is loaded only when a database is there, and a Node without it reads none.
  Opening a database in WAL mode makes its -wal and -shm files when they are missing, even to read: so where they aren't there (its
  tool isn't running), it is opened as a file that doesn't change, which makes nothing beside it.
*/
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { DatabaseSync } from "node:sqlite";

export type Row = Record<string, unknown>;
type Param = string | number;

/** How long rows are read before the engine does other work, in ms: by the clock, since a few rows of a large table with no index take as long as thousands of others. */
const AT_ONCE = 10;

/** Whether a database keeps a write-ahead log, by its header. */
function keepsWal(path: string) {
  const fd = openSync(path, "r");
  try {
    const head = Buffer.alloc(20);
    readSync(fd, head, 0, 20, 0);
    return head[18] === 2 || head[19] === 2;
  } finally {
    closeSync(fd);
  }
}

const sizeOf = (path: string) => {
  const s = statSync(path, { throwIfNoEntry: false });
  return s?.isFile() ? s.size : undefined;
};

/** A database to read, in SQL that is written here with everything else as a parameter. */
export type Reading = {
  /** The columns a table has, none when it isn't there: tools add and drop them between versions. */
  columns(table: string): Set<string>;
  all(sql: string, ...params: Param[]): Row[];
  get(sql: string, ...params: Param[]): Row | undefined;
  /** Row by row, letting the engine do other work every so often, until `fn` says false. */
  each(sql: string, params: Param[], fn: (r: Row) => void | false): Promise<void>;
};

/**
  What `read` makes of the database at `path`: undefined when there is none, null when it can't be read now (locked, damaged, not the
  shape we know), which is said nowhere: that tool's sessions are one source less this time.
*/
export async function reading<T>(path: string, read: (db: Reading) => Promise<T> | T): Promise<T | null | undefined> {
  if (sizeOf(path) === undefined) return undefined;
  let db: DatabaseSync | undefined;
  try {
    const { DatabaseSync } = (process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite") | undefined) ?? {};
    if (!DatabaseSync) return undefined;
    const [log, shared] = [sizeOf(`${path}-wal`), sizeOf(`${path}-shm`)];
    // A log with something in it and no index beside it (a copy, a crash): what the database says without it is old, and reading it
    // with it would write the index. Its tool puts that right as it starts; until then it can't be read.
    if (keepsWal(path) && log && shared === undefined) return null;
    const still = keepsWal(path) && (log === undefined || shared === undefined);
    db = still ? new DatabaseSync(new URL(`${pathToFileURL(path).href}?immutable=1`), { readOnly: true }) : new DatabaseSync(path, { readOnly: true });
    const on = db;
    on.exec("PRAGMA busy_timeout = 100");
    return await read({
      columns: (table) => new Set((on.prepare("SELECT name FROM pragma_table_info(?)").all(table) as Row[]).map((r) => String(r.name))),
      all: (sql, ...params) => on.prepare(sql).all(...params) as Row[],
      get: (sql, ...params) => on.prepare(sql).get(...params) as Row | undefined,
      each: async (sql, params, fn) => {
        let since = performance.now();
        for (const r of on.prepare(sql).iterate(...params)) {
          if (fn(r as Row) === false) break;
          if (performance.now() - since < AT_ONCE) continue;
          await new Promise((r) => setImmediate(r));
          since = performance.now();
        }
      },
    });
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // as it is
    }
  }
}
