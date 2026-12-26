/*
  What "Add $5" on a session's spend limit makes of it (DetailsParts.tsx, App.tsx's ⌘K), kept apart from React so
  engine/test/code-face-fixes.test.ts can run it (no React and no alias imports).
*/

/**
  What "Add $5" sets the limit to: five more than the limit, or than what is already spent when that is more (no limit
  yet, or one it went past), so the press never sets a limit the session is already over.
*/
export const addFive = (limit: number | undefined, spent: number) => Number((Math.max(limit ?? 0, spent) + 5).toFixed(2));
