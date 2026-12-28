import { clean } from "./address.ts";

/** What the Mac's list calls this phone. `touch`: how many fingers it takes, since an iPad says it is a Mac. */
export function phoneName(ua: string, touch: number): string {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return "iPad";
  if (/Android/.test(ua)) {
    // "Android 15; Pixel 9 Build/…": newer Chromes say K for every one.
    const model = clean(/Android [^;)]*; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua)?.[1] ?? "", 40);
    return model && !/^(?:K|wv|Mobile|Tablet)$/.test(model) ? model : "Android";
  }
  return /Windows/.test(ua) ? "Windows" : /Macintosh/.test(ua) ? "Mac" : "Browser";
}
