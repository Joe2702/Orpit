import Capacitor
import UIKit
import WebKit

/// Apple's own sheet for Orpit's sheets, and Apple's own box for its questions
/// ("Delete this habit?"), on iPhones with Liquid Glass (iOS 26 on). They're
/// the same glass as the tab bar, and pull, resize and make room for the
/// keyboard the way every sheet on the phone does.
///
/// What's in a sheet is still the page's. The page opens a second window,
/// which here is a see-through web view inside the sheet: the same app, in the
/// same memory, so the page draws straight into it (web/src/lib/nativeSheet.tsx).
@objc(OrbitSheetPlugin)
public class OrbitSheetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitSheetPlugin"
    public let jsName = "OrbitSheet"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hold", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cover", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
    ]

    private var screen: OrpitViewController? { bridge?.viewController as? OrpitViewController }
    private weak var question: UIAlertController?
    private var sides: [NSKeyValueObservation] = []
    private var answer: ((Bool) -> Void)?

    @objc func available(_ call: CAPPluginCall) {
        if #available(iOS 26.0, *) {
            call.resolve(["ok": true])
        } else {
            call.resolve(["ok": false])
        }
    }

    /// { height, dark, steps, stay, fill, radius }: puts the sheet up, or
    /// changes the one that's up. Resolves once it's there.
    @objc func show(_ call: CAPPluginCall) {
        var look = SheetLook()
        look.height = CGFloat(call.getDouble("height") ?? 400)
        look.dark = call.getBool("dark") ?? true
        look.steps = call.getBool("steps") ?? false
        look.stay = call.getBool("stay") ?? false
        look.fill = SheetLook.color(call.getString("fill") ?? "")
        look.radius = call.getDouble("radius").map { CGFloat($0) }
        DispatchQueue.main.async { [weak self] in
            guard let screen = self?.screen, let host = screen.sheetHost else { return call.reject("no window") }
            host.onClosed = { self?.notifyListeners("closed", data: [:]) }
            host.onTried = { self?.notifyListeners("tried", data: [:]) }
            host.onStep = { self?.notifyListeners("step", data: ["tall": $0]) }
            host.show(look, from: screen) { call.resolve() }
        }
    }

    /// Slides it away. Resolves once it's gone.
    @objc func drop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let host = self.screen?.sheetHost else { return call.resolve() }
            host.drop { call.resolve() }
        }
    }

    /// { on }: a finger is on something in the sheet that drags by itself (the
    /// sleep dial, a slider), so the sheet stays where it is meanwhile.
    @objc func hold(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            self.screen?.sheetHost?.hold(on)
            call.resolve()
        }
    }

    /// { on }: the app is locked. Nothing of the sheet, or of a question, shows
    /// over the lock; the sheet comes back as it was once it's unlocked.
    @objc func cover(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            if on { self.settle(false) }
            self.screen?.sheetHost?.cover(on)
            call.resolve()
        }
    }

    /// { title, message, yes, no, danger, dark, rtl, tint }: resolves { yes }.
    @objc func ask(_ call: CAPPluginCall) {
        let danger = call.getBool("danger") ?? true
        DispatchQueue.main.async { [weak self] in
            guard let self, let screen = self.screen else { return call.reject("no window") }
            self.settle(false)
            let title = call.getString("title"), message = call.getString("message")
            let box = UIAlertController(title: title, message: message, preferredStyle: .alert)
            box.overrideUserInterfaceStyle = call.getBool("dark") ?? true ? .dark : .light
            let tint = SheetLook.color(call.getString("tint") ?? "")
            if let tint { box.view.tintColor = tint }
            self.answer = { call.resolve(["yes": $0]) }
            box.addAction(UIAlertAction(title: call.getString("no"), style: .cancel) { [weak self] _ in self?.reply(false) })
            let yes = UIAlertAction(title: call.getString("yes"), style: danger ? .destructive : .default) { [weak self] _ in self?.reply(true) }
            box.addAction(yes)
            // Filled with the theme's colour, under white: only where white reads on it.
            if !danger, tint.map(SheetLook.carriesWhite) ?? true { box.preferredAction = yes }
            self.question = box
            screen.present(box, animated: true)
            let rtl = call.getBool("rtl") ?? false
            box.view.start(from: rtl)
            // It lines its words up again whenever it's laid out, so they're held there.
            self.sides = box.view.labels.filter { [title, message].contains($0.text) }.map { words in
                words.observe(\.textAlignment, options: .initial) { words, _ in
                    let side: NSTextAlignment = rtl ? .right : .left
                    if words.textAlignment != side { words.textAlignment = side }
                }
            }
            // Something else has the screen: the page asks by itself instead.
            if box.presentingViewController == nil {
                self.answer = nil
                call.reject("busy")
            }
        }
    }

    private func reply(_ yes: Bool) {
        let done = answer
        answer = nil
        sides = []
        done?(yes)
    }

    /// Takes down a question nobody answered.
    private func settle(_ yes: Bool) {
        question?.presentingViewController?.dismiss(animated: false)
        question = nil
        reply(yes)
    }
}

/// How the sheet looks: the theme's own colours, in the phone's own sheet.
struct SheetLook {
    var height: CGFloat = 400
    var dark = true
    /// Opens at half the screen and pulls up to all of it, instead of fitting what's in it.
    var steps = false
    /// Can't be pulled away: something in it is still being saved, or was typed
    /// and isn't yet (the page asks first).
    var stay = false
    /// For themes with solid panels (Terminal, Chalkboard); nil is glass.
    var fill: UIColor?
    /// For themes with square corners; nil is the phone's own.
    var radius: CGFloat?

    /// #rrggbb or #rrggbbaa.
    static func color(_ hex: String) -> UIColor? {
        let digits = hex.dropFirst()
        guard hex.hasPrefix("#"), digits.count == 6 || digits.count == 8, let v = UInt64(digits, radix: 16) else { return nil }
        let rgba = digits.count == 6 ? v << 8 | 0xff : v
        let part = { (shift: UInt64) in CGFloat(rgba >> shift & 0xff) / 255 }
        return UIColor(red: part(24), green: part(16), blue: part(8), alpha: part(0))
    }

    /// Whether white text reads on it (3:1, what bold text needs).
    static func carriesWhite(_ color: UIColor) -> Bool {
        var (r, g, b, a) = (CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0))
        guard color.getRed(&r, green: &g, blue: &b, alpha: &a) else { return true }
        let light = { (v: CGFloat) in v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        return 1.05 / (0.2126 * light(r) + 0.7152 * light(g) + 0.0722 * light(b) + 0.05) >= 3
    }
}

/// The sheet, and the see-through web view that fills it.
final class SheetHost: UIViewController, UISheetPresentationControllerDelegate, UIGestureRecognizerDelegate {
    let webView: WKWebView
    /// Pulled down, or tapped outside.
    var onClosed: (() -> Void)?
    /// Someone tried to, while it stays.
    var onTried: (() -> Void)?
    /// Pulled up to its tall step (true), or back to half.
    var onStep: ((Bool) -> Void)?

    private enum Place { case down, rising, up, falling }
    private var place = Place.down
    /// Whether it should be up. It's asked to come and go faster than it moves,
    /// so each move, once it lands, looks here for the next.
    private var wanted = false
    /// The app is locked: the sheet is away, and comes back once it isn't.
    private var covered = false
    private var stands: Bool { wanted && !covered }
    private var look = SheetLook()
    private weak var screen: UIViewController?
    private var risen: [() -> Void] = []
    private var fallen: [() -> Void] = []
    private var held: [UIGestureRecognizer] = []
    /// iOS says when someone pulls a sheet that stays, but not when they tap
    /// outside it, so that tap is listened for here.
    private lazy var outside: UITapGestureRecognizer = {
        let tap = UITapGestureRecognizer(target: self, action: #selector(tappedOutside))
        tap.cancelsTouchesInView = false
        tap.delegate = self
        return tap
    }()

    init(webView: WKWebView) {
        self.webView = webView
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .pageSheet
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code") }

    /// On screen, or on its way there.
    var isUp: Bool { place == .up || place == .rising }

    override func viewDidLoad() {
        super.viewDidLoad()
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        webView.addGestureRecognizer(PullHandover(web: webView))
        // It ends where the keyboard begins, so the field being typed in and
        // the button under it stay in view (as fitWebView does for the page).
        view.keyboardLayoutGuide.usesBottomSafeArea = false
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])
    }

    /// What opens over the sheet (a calendar, the photo picker) is as dark or
    /// light as the sheet, whatever the phone is set to.
    override func present(_ screen: UIViewController, animated: Bool, completion: (() -> Void)? = nil) {
        if screen.overrideUserInterfaceStyle == .unspecified { screen.overrideUserInterfaceStyle = overrideUserInterfaceStyle }
        super.present(screen, animated: animated, completion: completion)
    }

    func show(_ next: SheetLook, from screen: UIViewController, done: @escaping () -> Void) {
        let moved = next.height != look.height || next.steps != look.steps
        look = next
        wanted = true
        self.screen = screen
        dress()
        if place == .up {
            if moved {
                sheetPresentationController?.animateChanges {
                    self.sheetPresentationController?.detents = self.detents()
                    self.sheetPresentationController?.invalidateDetents()
                }
            }
            return done()
        }
        risen.append(done)
        move()
    }

    func drop(done: @escaping () -> Void) {
        wanted = false
        fallen.append(done)
        move()
    }

    /// Taken right down, not just hidden: the dimmed page around a hidden sheet
    /// still caught the taps meant for the lock's own button, and closed it.
    func cover(_ on: Bool) {
        guard on != covered else { return }
        covered = on
        if on { viewIfLoaded?.endEditing(true) }
        // Out of sight at once, even halfway up.
        if place != .down { presentationController?.containerView?.isHidden = on }
        move()
    }

    func hold(_ on: Bool) {
        held.forEach { $0.isEnabled = true }
        held = []
        guard on, place == .up else { return }
        // The sheet's own pull, wherever UIKit keeps it: on the sheet's view or
        // on what holds it, never on what's inside.
        var layer = view.superview
        while let v = layer, !(v is UIWindow) {
            held += (v.gestureRecognizers ?? []).filter { $0 is UIPanGestureRecognizer && $0.isEnabled }
            layer = v.superview
        }
        held.forEach { $0.isEnabled = false }
    }

    private func dress() {
        let style: UIUserInterfaceStyle = look.dark ? .dark : .light
        overrideUserInterfaceStyle = style
        isModalInPresentation = look.stay
        outside.isEnabled = look.stay
        // Over the sheet's glass, a little of the theme's own dark or light, so
        // the quieter text reads well whatever's behind.
        viewIfLoaded?.backgroundColor = look.fill ?? (look.dark ? UIColor(white: 0.04, alpha: 0.35) : UIColor(white: 1, alpha: 0.3))
        guard let sheet = sheetPresentationController else { return }
        // The sheet's glass goes by this, not by what's in it.
        sheet.traitOverrides.userInterfaceStyle = style
        sheet.delegate = self
        sheet.prefersGrabberVisible = true
        sheet.preferredCornerRadius = look.radius
    }

    private func detents() -> [UISheetPresentationController.Detent] {
        // Never all the way up: a sheet that fills the screen loses its glass
        // and its edges (iOS turns it solid), so the tallest stops just short.
        let tall = { (context: any UISheetPresentationControllerDetentResolutionContext) in context.maximumDetentValue * 0.93 }
        if look.steps {
            return [.custom(identifier: .init("half")) { $0.maximumDetentValue * 0.55 }, .custom(identifier: .init("tall")) { tall($0) }]
        }
        return [.custom(identifier: .init("fit")) { [weak self] context in
            guard let self else { return nil }
            // A detent leaves room under it for the home indicator; what's in
            // the sheet already ends with a margin of its own.
            let spare = self.screen?.view.window?.safeAreaInsets.bottom ?? 0
            return min(max(120, self.look.height - spare), tall(context))
        }]
    }

    private func move() {
        switch place {
        case .down:
            fallen.forEach { $0() }
            fallen = []
            if stands { rise() }
        case .up:
            risen.forEach { $0() }
            risen = []
            if !stands { fall() }
        case .rising, .falling:
            break // it comes back here when it lands
        }
    }

    private func rise() {
        guard let screen else { return }
        // Another screen (a question, the photo picker) still sliding away: wait
        // for it, or iOS drops this one without a word.
        if let other = screen.presentedViewController, other !== self {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
                if let self, self.place == .down, self.stands { self.rise() }
            }
            return
        }
        loadViewIfNeeded()
        dress()
        sheetPresentationController?.detents = detents()
        sheetPresentationController?.selectedDetentIdentifier = nil
        place = .rising
        onStep?(false)
        screen.present(self, animated: true) { [weak self] in
            if let self { self.presentationController?.containerView?.addGestureRecognizer(self.outside) }
            guard let self else { return }
            self.place = .up
            // The window to type in, so a sheet that starts in a field gets the keyboard.
            if self.stands { self.webView.becomeFirstResponder() }
            self.move()
        }
    }

    private func fall() {
        // Locked with the photo picker open over it: that goes first, by itself.
        if covered, let over = presentedViewController, !over.isBeingDismissed {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
                if let self, self.place == .up { self.move() }
            }
            return
        }
        place = .falling
        hold(false)
        presentingViewController?.dismiss(animated: !covered) { [weak self] in
            if let self, self.place == .falling { self.landed() }
        }
    }

    private func landed() {
        place = .down
        if !stands { (screen as? CAPBridgeViewController)?.webView?.becomeFirstResponder() }
        move()
    }

    func sheetPresentationControllerDidChangeSelectedDetentIdentifier(_ sheet: UISheetPresentationController) {
        onStep?(sheet.selectedDetentIdentifier == .init("tall"))
    }

    func presentationControllerDidAttemptToDismiss(_ presentationController: UIPresentationController) {
        tried()
    }

    @objc private func tappedOutside() { tried() }

    private func tried() {
        if place == .up, stands, presentedViewController == nil { onTried?() }
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard gestureRecognizer === outside, let sheet = presentationController?.presentedView else { return true }
        return !sheet.bounds.contains(touch.location(in: sheet))
    }

    /// The dimmed page has a tap of its own, which the sheet turns down without a word.
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        gestureRecognizer === outside
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        guard place != .down else { return }
        hold(false)
        // Pulled away just as the app locked: it's back after, like any other.
        if covered { return landed() }
        wanted = false
        landed()
        onClosed?()
    }
}

/// Lets a pull down on what's in the sheet move the sheet, once that's
/// scrolled to its top. iOS does this for its own lists, but a list inside a
/// web view keeps the finger to itself. This only watches: it never takes a
/// touch, it just has the list let go of one that's the sheet's.
final class PullHandover: UIGestureRecognizer {
    private weak var web: WKWebView?
    private var lists: [UIScrollView] = []
    private var from = CGPoint.zero
    private var handed = false

    init(web: WKWebView) {
        self.web = web
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
    }

    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        guard let web, let touch = touches.first, event.touches(for: self)?.count == 1 else {
            lists = handed ? lists : []
            return
        }
        from = touch.location(in: web)
        lists = Self.lists(in: web.scrollView, at: from, of: web)
        if lists.contains(where: { $0.contentOffset.y > 0.5 }) { lists = [] }
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        guard !handed, !lists.isEmpty, let web, let touch = touches.first else { return }
        let at = touch.location(in: web)
        let (x, y) = (abs(at.x - from.x), at.y - from.y)
        if y > 2, y > x {
            handed = true
            lists.forEach { $0.panGestureRecognizer.isEnabled = false }
        } else if y < -2 || x > 6 {
            lists = [] // up or across: the list's own
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { finish(event) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { finish(event) }

    private func finish(_ event: UIEvent) {
        let left = event.touches(for: self)?.contains { $0.phase != .ended && $0.phase != .cancelled } ?? false
        if !left { state = .failed }
    }

    override func reset() {
        if handed { lists.forEach { $0.panGestureRecognizer.isEnabled = true } }
        handed = false
        lists = []
    }

    /// The lists under a point that go up and down.
    private static func lists(in view: UIView, at point: CGPoint, of web: UIView) -> [UIScrollView] {
        view.subviews.flatMap { sub -> [UIScrollView] in
            let deeper = lists(in: sub, at: point, of: web)
            guard let list = sub as? UIScrollView, list.isScrollEnabled, list.contentSize.height > list.bounds.height + 1,
                  list.convert(list.bounds, to: web).contains(point) else { return deeper }
            return [list] + deeper
        }
    }
}

/// Stands in front of Capacitor's own handler, to answer the one window the
/// page opens for its sheets. Everything else goes on to Capacitor's.
final class SheetWindows: NSObject, WKUIDelegate {
    private let next: NSObject & WKUIDelegate
    private let links = SheetLinks()
    private let made: (WKWebView) -> Void

    init(next: NSObject & WKUIDelegate, made: @escaping (WKWebView) -> Void) {
        self.next = next
        self.made = made
    }

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || next.responds(to: selector)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        next.responds(to: selector) ? next : nil
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        let address = navigationAction.request.url?.absoluteString ?? ""
        guard address.isEmpty || address == "about:blank" else {
            return next.webView?(webView, createWebViewWith: configuration, for: navigationAction, windowFeatures: windowFeatures)
        }
        // Its own, so Capacitor's scripts aren't loaded into it as well.
        configuration.userContentController = WKUserContentController()
        let window = WKWebView(frame: webView.bounds, configuration: configuration)
        window.isOpaque = false
        window.backgroundColor = .clear
        window.underPageBackgroundColor = .clear
        window.scrollView.backgroundColor = .clear
        window.scrollView.contentInsetAdjustmentBehavior = .never
        window.scrollView.bounces = false
        // The window is one fixed screen, like the page; its parts scroll themselves.
        window.scrollView.isScrollEnabled = false
        if #available(iOS 26.0, *) {
            window.scrollView.topEdgeEffect.isHidden = true
            window.scrollView.bottomEdgeEffect.isHidden = true
        }
        window.allowsLinkPreview = webView.allowsLinkPreview
        window.uiDelegate = next
        window.navigationDelegate = links
        window.capacitor.setKeyboardShouldRequireUserInteraction(false)
        #if DEBUG
        window.isInspectable = true
        #endif
        made(window)
        return window
    }
}

/// The sheet's window shows only what the page draws in it. A link opens in
/// the browser, as it does from the page.
///
/// On its own, not part of `SheetWindows`: that one hands on whatever it
/// doesn't answer, and Capacitor takes any window starting to load for the
/// page being replaced, and drops everything the page listens for (a
/// notification's buttons, coming back to the app, the widgets' queue).
final class SheetLinks: NSObject, WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url, url.absoluteString != "about:blank" else { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if navigationAction.navigationType == .linkActivated { UIApplication.shared.open(url) }
    }
}
