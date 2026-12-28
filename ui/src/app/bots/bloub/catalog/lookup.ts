/** Known preset IDs always resolve. JavaScript callers can supply unknown strings. */
function createLookup<T extends { readonly id: string }>(entries: readonly T[]) {
  const index = new Map<string, T>(entries.map((entry) => [entry.id, entry]));

  function find(id: T["id"]): T;
  function find(id: string): T | undefined;
  function find(id: string) {
    return index.get(id);
  }

  return find;
}

export { createLookup };
