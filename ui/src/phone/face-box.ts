/*
  The app's faces ask how large their box is in the screen's own dots (ui/src/app/bots/face-live.ts), which the app's window tells and
  Safari doesn't: there the very asking is refused, and with it the page. So where it isn't known, the page's own size is taken and the
  dots are worked out from it. Read before face-live.ts, which makes its one observer as it is loaded. Nothing else on this page has one.
*/
const Plain = globalThis.ResizeObserver;
if (Plain && !("devicePixelContentBoxSize" in ResizeObserverEntry.prototype))
  globalThis.ResizeObserver = class extends Plain {
    constructor(hear: ResizeObserverCallback) {
      super((list, all) => hear(list.map((e) => ({ target: e.target, contentRect: e.contentRect, devicePixelContentBoxSize: [{ inlineSize: Math.round(e.contentRect.width * devicePixelRatio), blockSize: Math.round(e.contentRect.height * devicePixelRatio) }] }) as unknown as ResizeObserverEntry), all));
    }
    observe(el: Element) {
      super.observe(el);
    }
  };
export {};
