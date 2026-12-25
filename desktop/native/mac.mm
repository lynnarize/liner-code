/*
  The few Mac things Electron has no API for, as a Node-API addon the main process loads:
  the window see-through to the desktop, crisp or blurred (Background: Desktop), where the traffic
  lights sit, the trackpad's tap, keeping Apple Intelligence's badge off the page's text fields, and holding the Mac's sleep for a moment. Node-API is ABI-stable, so it builds against any Node's headers and loads
  in Electron. desktop/build.ts compiles it; without it the shell falls back to what Electron has.
*/
#import <AppKit/AppKit.h>
#import <IOKit/IOMessage.h>
#import <IOKit/pwr_mgt/IOPMLib.h>
#include <atomic>
#include <node_api.h>

static NSString* const kBackdrop = @"liner.backdrop";

static NSView* viewArg(napi_env env, napi_value v) {
  void* data = nullptr;
  size_t len = 0;
  if (napi_get_buffer_info(env, v, &data, &len) != napi_ok || len < sizeof(void*)) return nil;
  return (__bridge NSView*)(*(void**)data);
}

static NSString* stringArg(napi_env env, napi_value v) {
  char buf[64] = {0};
  size_t len = 0;
  if (napi_get_value_string_utf8(env, v, buf, sizeof buf, &len) != napi_ok) return @"";
  return [NSString stringWithUTF8String:buf];
}

static napi_value undefinedValue(napi_env env) {
  napi_value u;
  napi_get_undefined(env, &u);
  return u;
}

/*
  backdrop(handle, material): what sits behind the transparent page. solid keeps the window opaque
  with the system's window colour, so macOS composites only what's in it. Electron's own
  full-window vibrancy view, which only serves to make the page transparent, stays hidden: a live
  material behind the whole window keeps WindowServer's GPU busy whenever anything behind it moves.
  clear and frost are the desktop behind the whole window (Background: Desktop): the window turns
  transparent and the page tints itself. clear has no material at all, so WindowServer only blends
  the window over what's behind, which costs next to nothing; frost puts a blur behind the whole
  window, and that one does cost the GPU whenever something behind it moves.
*/
static napi_value Backdrop(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) return undefinedValue(env);
  NSView* content = viewArg(env, argv[0]);
  NSWindow* window = content.window;
  if (!content || !window) return undefinedValue(env);
  NSString* material = stringArg(env, argv[1]);

  BOOL frost = [material isEqualToString:@"frost"];
  BOOL see = frost || [material isEqualToString:@"clear"];
  BOOL turned = window.opaque == see;
  window.opaque = !see;
  window.backgroundColor = see ? NSColor.clearColor : NSColor.windowBackgroundColor;
  // A clear window's shadow follows what's drawn in it, which changes with the page's tint, blur or
  // none, and the opacity itself: worked out again a moment after each call, once the page has
  // painted, and once for a run of calls (a slider dragged sends one per step).
  [NSObject cancelPreviousPerformRequestsWithTarget:window selector:@selector(invalidateShadow) object:nil];
  if (see || turned) [window performSelector:@selector(invalidateShadow) withObject:nil afterDelay:0.25];
  NSView* ours = nil;
  for (NSView* v in content.subviews) {
    if ([v.identifier hasPrefix:kBackdrop]) ours = v;
    else if ([v isKindOfClass:NSVisualEffectView.class]) v.hidden = YES;
  }
  NSString* kind = [kBackdrop stringByAppendingString:@".frost"];
  if (ours && (!frost || ![ours.identifier isEqualToString:kind])) {
    [ours removeFromSuperview];
    ours = nil;
  }
  if (!frost) return undefinedValue(env);

  if (!ours) {
    NSVisualEffectView* fx = [[NSVisualEffectView alloc] init];
    fx.material = NSVisualEffectMaterialUnderWindowBackground;
    fx.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    // The desktop stays blurred behind the window when it's in the background too: following the
    // window's state would turn it to a flat grey whenever another app is in front.
    fx.state = NSVisualEffectStateActive;
    fx.identifier = kind;
    ours = fx;
    [content addSubview:ours positioned:NSWindowBelow relativeTo:nil];
  }
  // The whole window, following its size, with nothing masked out.
  ours.hidden = NO;
  ours.frame = content.bounds;
  ours.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  return undefinedValue(env);
}

/*
  lights(handle) → { x, y }: y is the traffic lights' centre from the top, x where they end
  (0 in full screen, where they're hidden), so the page's sidebar name lines up with them.
*/
static napi_value Lights(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  NSView* content = argc ? viewArg(env, argv[0]) : nil;
  NSWindow* window = content.window;
  NSButton* close = [window standardWindowButton:NSWindowCloseButton];
  NSButton* zoom = [window standardWindowButton:NSWindowZoomButton];
  if (!close || !zoom || !close.superview) return undefinedValue(env);
  NSRect c = [close.superview convertRect:close.frame toView:nil];
  NSRect z = [zoom.superview convertRect:zoom.frame toView:nil];
  BOOL full = (window.styleMask & NSWindowStyleMaskFullScreen) != 0;
  CGFloat height = window.contentView.bounds.size.height;
  napi_value out, x, y;
  napi_create_object(env, &out);
  napi_create_int32(env, (int)lround(height - NSMidY(c)), &y);
  napi_create_int32(env, full ? 0 : (int)lround(NSMaxX(z)), &x);
  napi_set_named_property(env, out, "x", x);
  napi_set_named_property(env, out, "y", y);
  return out;
}

static napi_value Haptic(napi_env env, napi_callback_info info) {
  [[NSHapticFeedbackManager defaultPerformer] performFeedbackPattern:NSHapticFeedbackPatternGeneric performanceTime:NSHapticFeedbackPerformanceTimeNow];
  return undefinedValue(env);
}

/*
  macOS 27 floats an Apple Intelligence badge (its "lightweight UI" window) over any focused
  text field, and offers no switch for it. The composer is a chat with an agent, where it's in
  the way, so whenever AppKit puts it up, it goes away again.
*/
static id badgeObserver = nil;
static napi_value QuietWritingBadge(napi_env env, napi_callback_info info) {
  if (badgeObserver) return undefinedValue(env);
  badgeObserver = [[NSNotificationCenter defaultCenter] addObserverForName:NSApplicationDidUpdateNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification* note) {
    for (NSWindow* w in NSApp.windows) {
      if (w.isVisible && [NSStringFromClass(w.class) containsString:@"LightweightUIHostWindow"]) {
        w.alphaValue = 0;
        w.ignoresMouseEvents = YES;
        [w orderOut:nil];
      }
    }
  }];
  return undefinedValue(env);
}

/*
  watchSleep(onSleep, onWake) → whether the system tells: macOS says it is about to sleep and waits for letSleep(), up to 30
  seconds (desktop/src/sleep.ts asks the engine meanwhile). A sleep nobody lets go of, the main thread being stuck, goes on by
  itself after HOLD_MAX. An idle sleep is asked about first ("may it?") and is never refused here.
*/
static io_connect_t sleepPort = MACH_PORT_NULL;
static std::atomic<intptr_t> sleepHeld{0};
static napi_threadsafe_function sleepTold = nullptr;
static napi_threadsafe_function wakeTold = nullptr;
static const int64_t HOLD_MAX = 12;

static void letSleepGo(intptr_t id) {
  // Once for each: whoever comes second finds another sleep's, or none.
  if (id && sleepHeld.compare_exchange_strong(id, 0)) IOAllowPowerChange(sleepPort, id);
}

static void powerSaid(void* refcon, io_service_t service, natural_t message, void* argument) {
  intptr_t id = (intptr_t)argument;
  if (message == kIOMessageCanSystemSleep) {
    IOAllowPowerChange(sleepPort, id);
  } else if (message == kIOMessageSystemWillSleep) {
    // One before it that was never let go of is over.
    letSleepGo(sleepHeld.load());
    sleepHeld.store(id);
    if (napi_call_threadsafe_function(sleepTold, nullptr, napi_tsfn_nonblocking) != napi_ok) return letSleepGo(id);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, HOLD_MAX * NSEC_PER_SEC), dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ letSleepGo(id); });
  } else if (message == kIOMessageSystemHasPoweredOn) {
    napi_call_threadsafe_function(wakeTold, nullptr, napi_tsfn_nonblocking);
  }
}

static napi_value WatchSleep(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  napi_value out;
  bool on = sleepPort != MACH_PORT_NULL;
  if (!on && argc == 2) {
    napi_value name;
    napi_create_string_utf8(env, "liner.sleep", NAPI_AUTO_LENGTH, &name);
    if (napi_create_threadsafe_function(env, argv[0], nullptr, name, 0, 1, nullptr, nullptr, nullptr, nullptr, &sleepTold) == napi_ok &&
        napi_create_threadsafe_function(env, argv[1], nullptr, name, 0, 1, nullptr, nullptr, nullptr, nullptr, &wakeTold) == napi_ok) {
      // Listening doesn't keep the app up by itself.
      napi_unref_threadsafe_function(env, sleepTold);
      napi_unref_threadsafe_function(env, wakeTold);
      IONotificationPortRef port = nullptr;
      io_object_t notifier = IO_OBJECT_NULL;
      sleepPort = IORegisterForSystemPower(nullptr, &port, powerSaid, &notifier);
      on = sleepPort != MACH_PORT_NULL;
      if (on) CFRunLoopAddSource(CFRunLoopGetMain(), IONotificationPortGetRunLoopSource(port), kCFRunLoopCommonModes);
    }
  }
  napi_get_boolean(env, on, &out);
  return out;
}

static napi_value LetSleep(napi_env env, napi_callback_info info) {
  letSleepGo(sleepHeld.load());
  return undefinedValue(env);
}

/* displayAsleep() → whether the main display is off: a Mac woken for a moment with its lid shut is not awake for anyone. */
static napi_value DisplayAsleep(napi_env env, napi_callback_info info) {
  napi_value out;
  napi_get_boolean(env, CGDisplayIsAsleep(CGMainDisplayID()), &out);
  return out;
}

NAPI_MODULE_INIT() {
  const struct { const char* name; napi_callback fn; } fns[] = {
    {"backdrop", Backdrop}, {"lights", Lights}, {"haptic", Haptic}, {"quietWritingBadge", QuietWritingBadge},
    {"watchSleep", WatchSleep}, {"letSleep", LetSleep}, {"displayAsleep", DisplayAsleep},
  };
  for (const auto& f : fns) {
    napi_value v;
    napi_create_function(env, f.name, NAPI_AUTO_LENGTH, f.fn, nullptr, &v);
    napi_set_named_property(env, exports, f.name, v);
  }
  return exports;
}
