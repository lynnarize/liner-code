/*
  Home's greeting and what Plan adds to an ask, apart from React and the page so plain Node can test them (engine/test/home-plan.test.ts).
*/

/** The greeting for an hour of the day (0 to 23), by the first name when there is one. The small hours are still the evening. */
export function greetingAt(hour: number, name: string): string {
  if (hour >= 5 && hour < 12) return name ? `Good morning, ${name}` : "Good morning";
  if (hour >= 12 && hour < 18) return name ? `Good afternoon, ${name}` : "Good afternoon";
  return name ? `Good evening, ${name}` : "Good evening";
}

/** The most of a message the engine keeps as what the chat shows (runtime.ts shownOf). */
const SHOWN_MAX = 2000;

/**
  An ask sent with Plan on: your words first, so a command in them is still one, and then the rule. The chat shows your words alone, with the
  rest under What the agent was told. Words too long for that go as they are, as the chat would show them cut.
*/
export function planned(words: string, rule: string): { text: string; shown?: { text: string } } {
  const mine = words.trim();
  if (!mine) return { text: rule };
  return { text: `${mine}\n\n${rule}`, ...(mine.length <= SHOWN_MAX ? { shown: { text: mine } } : {}) };
}
