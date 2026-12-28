// SwipeHost — a one-screen iOS app that holds a WKWebView and drives WebKit's
// own Back swipe (the path Safari's edge swipe takes after the finger lifts:
// ViewGestureController shows the snapshot, goes Back, hides the page until
// its next commit, then removes the snapshot). WebKit's layout tests reach it
// through the same two testing selectors (UIScriptController beginBackSwipe /
// completeBackSwipe). Built and run by scripts/ios-sim/swipe_host.py (MEH-4167).
//
// Args: <list url> <rounds> [<css selector of what to tap>]. Every gap between the snapshot and the live page
// shows the window behind the web view, painted magenta, so one blank frame
// is a flat frame in the screen recording. A control at the start hides the
// web view for three display frames: if the recording misses it, the run
// proves nothing.
import UIKit
import WebKit

final class Host: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    var web: WKWebView!
    var rounds = 4
    var selector = "[data-testid=\"producer-card\"]"
    var cacheIntl = false
    var round = 0
    var link: CADisplayLink?
    var hiddenTicks = 0

    func log(_ s: String) {
        print("SWIPEHOST \(String(format: "%.3f", CACurrentMediaTime())) \(s)")
        fflush(stdout)
    }

    func after(_ s: Double, _ f: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f)
    }

    func js(_ code: String, _ label: String, then: (() -> Void)? = nil) {
        web.evaluateJavaScript(code) { r, e in
            self.log("\(label) \(r.map { "\($0)" } ?? "nil")\(e.map { " error \($0)" } ?? "")")
            then?()
        }
    }

    func call(_ name: String) {
        let sel = NSSelectorFromString(name)
        guard web.responds(to: sel) else { log("MISSING \(name)"); return }
        web.perform(sel)
        log("CALLED \(name)")
    }

    func application(_ app: UIApplication, didFinishLaunchingWithOptions o: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let args = CommandLine.arguments
        let url = URL(string: args.count > 1 ? args[1] : "https://mehamakor.co.il/he/producers")!
        if args.count > 2, let n = Int(args[2]) { rounds = n }
        if args.count > 3 { selector = args[3] }
        if args.count > 4 { cacheIntl = args[4] == "cache" }
        let magenta = UIColor(red: 1, green: 0, blue: 1, alpha: 1)
        window = UIWindow(frame: UIScreen.main.bounds)
        window!.backgroundColor = magenta
        let vc = UIViewController()
        vc.view.backgroundColor = magenta
        let cfg = WKWebViewConfiguration()
        // Was a page restored from the back/forward cache? pageshow fires
        // again in the restored document with persisted = true.
        cfg.userContentController.addUserScript(WKUserScript(source:
            "addEventListener('pageshow', (e) => { window.__bf = e.persisted; });",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if cacheIntl {
            // A/B on the live site: the same pages with every Intl formatter
            // built once per (locale, options), what lib/intl-cache.js does.
            cfg.userContentController.addUserScript(WKUserScript(source: Host.intlCache,
                injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        web = WKWebView(frame: vc.view.bounds, configuration: cfg)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.allowsBackForwardNavigationGestures = true
        web.underPageBackgroundColor = magenta
        if #available(iOS 16.4, *) { web.isInspectable = true }
        vc.view.addSubview(web)
        window!.rootViewController = vc
        window!.makeKeyAndVisible()
        log("LOAD \(url.absoluteString) rounds \(rounds) intl-cache \(cacheIntl)")
        var req = URLRequest(url: url)
        // Release gate (MEH-4167): staging sits behind Vercel Deployment
        // Protection. The secret comes in the environment, only for a launch
        // on the site under test (never the baseline host), goes in a header
        // of this first request only, and Vercel answers with a cookie that
        // carries the rest of the session. It is never logged or put in a URL.
        if let bypass = ProcessInfo.processInfo.environment["BYPASS"], !bypass.isEmpty {
            req.setValue(bypass, forHTTPHeaderField: "x-vercel-protection-bypass")
            req.setValue("true", forHTTPHeaderField: "x-vercel-set-bypass-cookie")
            log("BYPASS header on the first request")
        }
        web.load(req)
        after(15) { self.control() }
        return true
    }

    // Three display frames with the web view hidden: the instrument's known positive.
    func control() {
        hiddenTicks = 0
        link = CADisplayLink(target: self, selector: #selector(tick))
        link!.add(to: .main, forMode: .common)
    }

    @objc func tick() {
        hiddenTicks += 1
        if hiddenTicks == 1 { web.isHidden = true; log("CONTROL hide") }
        else if hiddenTicks == 4 {
            web.isHidden = false
            link?.invalidate()
            log("CONTROL show")
            after(4) { self.next() }
        }
    }

    func next() {
        if round >= rounds { bfcache(); return }
        let i = round
        round += 1
        // A card in the first rows, a different one each round (the list is
        // what Sapir swipes Back to).
        let sel = selector.replacingOccurrences(of: "'", with: "\\'")
        js("(() => { const c = document.querySelectorAll('\(sel)');"
           + " if (!c.length) return 'no cards at ' + location.pathname;"
           + " const k = Math.min(\(i), c.length - 1); c[k].scrollIntoView({block: 'center'}); c[k].click();"
           + " return 'clicked ' + k + ' of ' + c.length; })()", "ROUND \(i) tap") {
            self.after(7) {
                self.js("location.pathname + ' scrollY ' + Math.round(scrollY)", "ROUND \(i) opened") {
                    self.js("window.scrollTo(0, 400); 'scrolled'", "ROUND \(i) page") {
                        self.after(2) { self.swipe(i) }
                    }
                }
            }
        }
    }

    // Leave the site for another one and come Back, as a visitor does after
    // the WhatsApp button (MEH-4167): restored from the back/forward cache,
    // or loaded again? The page here was reached by a full load.
    func bfcache() {
        // a business page (sent with no-store) and the home page (cached 60 s):
        // if only the home page is restored, no-store is what stops it
        js("(document.querySelector('[data-testid=\"producer-card\"] a') || {}).href || ''", "BFCACHE card") {
            self.web.evaluateJavaScript("[(document.querySelector('[data-testid=\"producer-card\"] a') || {}).href || '', location.origin + '/']") { r, _ in
                let urls = (r as? [String] ?? []).filter { !$0.isEmpty }
                self.bfOne(urls, 0)
            }
        }
    }

    func bfOne(_ urls: [String], _ k: Int) {
        guard k < urls.count, let u = URL(string: urls[k]) else { log("DONE"); after(2) { exit(0) }; return }
        web.load(URLRequest(url: u))
        after(8) {
            self.web.load(URLRequest(url: URL(string: "https://example.com/")!))
            self.after(6) {
                self.web.goBack()
                self.after(5) {
                    self.js("String(window.__bf) + ' ' + performance.getEntriesByType('navigation')[0]?.type + ' ' + location.pathname",
                            "BFCACHE \(k) restored") { self.bfOne(urls, k + 1) }
                }
            }
        }
    }

    func swipe(_ i: Int) {
        log("ROUND \(i) canGoBack \(web.canGoBack)")
        js(Host.arm, "ROUND \(i) arm") { self.begin(i) }
    }

    // What the page does between popstate and its first frame: when JS
    // yields (timeout0), the first animation frame, the longest frame gap,
    // DOM mutations, and resources fetched again after the Back.
    static let arm = """
    (() => { const L = window.__sw = {t0: 0, raf: [], marks: [], mut: 0, lastMut: 0};
      addEventListener('popstate', () => { L.t0 = performance.now();
        setTimeout(() => L.marks.push('timeout0 ' + Math.round(performance.now() - L.t0)), 0);
        requestAnimationFrame(() => L.marks.push('raf1 ' + Math.round(performance.now() - L.t0)));
        new MutationObserver((m) => { L.mut += m.length; L.lastMut = Math.round(performance.now() - L.t0); })
          .observe(document.documentElement, {subtree: true, childList: true, attributes: true});
      }, {capture: true, once: true});
      const loop = (t) => { if (L.raf.length < 600) { L.raf.push(t); requestAnimationFrame(loop); } };
      requestAnimationFrame(loop); return 'armed'; })()
    """
    static let intlCache = """
    (() => { for (const k of ['DateTimeFormat', 'NumberFormat', 'Collator', 'ListFormat', 'PluralRules']) {
      const C = Intl[k]; if (!C) continue; const m = new Map();
      const W = function (l, o) { const key = JSON.stringify([l, o]); let f = m.get(key);
        if (!f) { f = new C(l, o); m.set(key, f); } return f; };
      W.prototype = C.prototype; W.supportedLocalesOf = C.supportedLocalesOf.bind(C); Intl[k] = W; } })();
    """
    static let report = """
    (() => { const L = window.__sw; if (!L || !L.t0) return 'no popstate';
      const f = L.raf.filter((t) => t >= L.t0); let gap = 0, at = 0;
      for (let i = 1; i < f.length; i++) if (f[i] - f[i-1] > gap) { gap = f[i] - f[i-1]; at = f[i-1] - L.t0; }
      const res = performance.getEntriesByType('resource').filter((e) => e.startTime >= L.t0);
      const slow = res.sort((a, b) => b.duration - a.duration).slice(0, 4)
        .map((e) => e.initiatorType + ' ' + Math.round(e.duration) + 'ms ' + e.name.slice(-60));
      return [L.marks.join(' '), 'firstFrame ' + Math.round((f[0] || 0) - L.t0), 'maxGap ' + Math.round(gap) + ' at ' + Math.round(at),
        'mutations ' + L.mut + ' last ' + L.lastMut, 'refetched ' + res.length, slow.join(' | ')].join(' ; '); })()
    """

    func begin(_ i: Int) {
        call("_beginBackSwipeForTesting")
        after(0.3) {
            self.call("_completeBackSwipeForTesting")
            self.log("ROUND \(i) SWIPE_END")
            self.after(6) {
                self.js("location.pathname + ' scrollY ' + Math.round(scrollY)", "ROUND \(i) back") {
                    self.js(Host.report, "ROUND \(i) timing") { self.next() }
                }
            }
        }
    }
}

UIApplicationMain(CommandLine.argc, CommandLine.unsafeArgv, nil, NSStringFromClass(Host.self))
