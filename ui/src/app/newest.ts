/*
  What was read lately, kept so that it needn't be read again, up to a size: the newest used stay, and the rest is read again when
  it is next asked for. For things that can be large and are asked for by many places (pictures in messages, versions of a design,
  the timelines of archived sessions): a plain Map of them only grows for as long as the window is open.
*/
export class Newest<T> {
  private kept = new Map<string, { value: T; size: number }>();
  private size = 0;
  private most: number;

  /** `most`: what all of it may come to, in whatever `set` is told as a size. */
  constructor(most: number) {
    this.most = most;
  }

  get(key: string): T | undefined {
    const had = this.kept.get(key);
    if (!had) return undefined;
    // Used just now, so it is the last to go.
    this.kept.delete(key);
    this.kept.set(key, had);
    return had.value;
  }

  set(key: string, value: T, size: number) {
    this.delete(key);
    this.kept.set(key, { value, size });
    this.size += size;
    for (const old of this.kept.keys()) {
      // The one just put in stays whatever its size: whoever asked is about to show it.
      if (this.size <= this.most || old === key) break;
      this.delete(old);
    }
  }

  delete(key: string) {
    this.size -= this.kept.get(key)?.size ?? 0;
    this.kept.delete(key);
  }

  /** The read of `key`, one for all who ask while it is on its way or kept. One that fails is asked again next time. */
  static reads<T>(most: number, sizeOf: (value: T) => number) {
    const kept = new Newest<Promise<T>>(most);
    const coming = new Map<string, Promise<T>>();
    return (key: string, read: () => Promise<T>): Promise<T> => {
      const had = coming.get(key) ?? kept.get(key);
      if (had) return had;
      const p = read();
      coming.set(key, p);
      p.then((value) => (coming.delete(key), kept.set(key, p, sizeOf(value))), () => coming.delete(key));
      return p;
    };
  }
}
