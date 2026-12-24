/** Whether a link of the app's own opens outside it: a web address in your browser, a mail address in your mail app. No other kind of address is passed on. No imports, so plain Node can test it (desktop/test/outward.test.ts). */
export const goesOutside = (href: string) => /^(?:https?|mailto):/i.test(href);
