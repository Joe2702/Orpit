import Capacitor
import UIKit
import WebKit

/// The Capacitor bridge (Main.storyboard), plus what lives in this app rather
/// than in an npm package.
class OrpitViewController: CAPBridgeViewController {

    /// Local plugins have to be registered by hand, as MainActivity does on
    /// Android: the bridge only finds npm packages' plugins by itself.
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(OrbitLockPlugin())
        bridge?.registerPluginInstance(OrbitTextPlugin())
        bridge?.registerPluginInstance(OrbitWidgetsPlugin())
        bridge?.registerPluginInstance(OrbitSharePlugin())
        bridge?.registerPluginInstance(OrbitBankPlugin())
        bridge?.registerPluginInstance(OrbitGlassPlugin())
        bridge?.registerPluginInstance(OrbitSheetPlugin())
        bridge?.registerPluginInstance(OrbitLivePlugin())
        bridge?.registerPluginInstance(OrbitPhonePlugin())
        bridge?.registerPluginInstance(OrbitMenuPlugin())
        bridge?.registerPluginInstance(OrbitContactsPlugin())
    }

    /// The sheet and its own web view, once the page has opened it (OrbitSheet.swift).
    private(set) var sheetHost: SheetHost?
    private var windows: SheetWindows?

    /// The photo picker, the share sheet, a question: over the sheet when it's
    /// up, since a screen can show only one thing at a time.
    override func present(_ screen: UIViewController, animated: Bool, completion: (() -> Void)? = nil) {
        if let host = sheetHost, host !== screen, host.isUp {
            return host.present(screen, animated: animated, completion: completion)
        }
        super.present(screen, animated: animated, completion: completion)
    }

    /// How much of the screen the keyboard covers now; 0 when it's away.
    private var keyboardCover: CGFloat = 0

    override func viewDidLoad() {
        super.viewDidLoad()
        if #available(iOS 26.0, *), let webView, let next = webView.uiDelegate as? NSObject & WKUIDelegate {
            webView.configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
            windows = SheetWindows(next: next) { [weak self] window in
                self?.sheetHost?.drop {}
                self?.sheetHost = SheetHost(webView: window)
            }
            webView.uiDelegate = windows
        }
        if let scrollView = webView?.scrollView {
            // The page runs edge to edge and keeps clear of the bars itself
            // (env(safe-area-inset-*)), so nothing native may make room for
            // them as well: that left a band of the screen outside the page.
            scrollView.contentInsetAdjustmentBehavior = .never
            scrollView.contentInset = .zero
            // iOS 26 frosts the top and bottom of any scroll view that runs
            // under the status bar and home indicator (the "scroll edge
            // effect"). The page is one fixed screen that draws its own bars,
            // and its own edge under the tab bar, so the system's only put a
            // grey haze over the top of every screen. Off.
            if #available(iOS 26.0, *) {
                scrollView.topEdgeEffect.isHidden = true
                scrollView.bottomEdgeEffect.isHidden = true
            }
        }
        let center = NotificationCenter.default
        for name in [
            UIResponder.keyboardWillChangeFrameNotification,
            UIResponder.keyboardWillHideNotification,
            UIResponder.keyboardDidHideNotification,
        ] {
            center.addObserver(self, selector: #selector(keyboardWillChange(_:)), name: name, object: nil)
        }
        center.addObserver(self, selector: #selector(becameActive), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        fitWebView(duration: 0)
    }

    /// The web view shrinks to sit above the keyboard, as Android's
    /// adjustResize does, so the sheets and composers (laid out for that) keep
    /// their field and Save button in view. Left alone, WKWebView slides the
    /// whole page up under the status bar instead. Once the keyboard has gone
    /// (said by any of the notifications that can say it), the web view gets
    /// the whole screen back.
    @objc private func keyboardWillChange(_ note: Notification) {
        guard let window = view.window else { return }
        // Typing in the sheet: it makes its own room, and the page behind it stays put.
        if sheetHost?.isUp == true { return }
        let info = note.userInfo ?? [:]
        let end = (info[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue ?? .zero
        let hiding = note.name != UIResponder.keyboardWillChangeFrameNotification
        let keyboard = window.convert(end, from: nil)
        let covered = max(0, window.bounds.maxY - keyboard.minY)
        // Only a real keyboard (216pt and up on any iPhone) takes room from
        // the page. Anything shorter is a bar iOS reports with no keyboard on
        // screen (the form bar, an autofill strip, a hardware keyboard's), and
        // shrinking for that left a dead band across the bottom of the app.
        keyboardCover = hiding || covered < 150 ? 0 : covered
        fitWebView(duration: info[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25)
    }

    /// Back from the background: whatever happened meanwhile, the web view
    /// fits the screen (less the keyboard, if one is still up).
    @objc private func becameActive() {
        fitWebView(duration: 0)
        OrpitFocusFilter.refresh()
    }

    private func fitWebView(duration: Double) {
        guard let webView = webView, let window = view.window else { return }
        var frame = window.bounds
        frame.size.height -= keyboardCover
        // What shows behind the (translucent, rounded) keyboard, or anywhere
        // the web view doesn't reach: the page's own background (the page
        // sets it, see theme.css), never white or the window's black.
        window.backgroundColor = webView.underPageBackgroundColor
        guard frame != webView.frame else { return }
        UIView.animate(withDuration: duration, delay: 0, options: [.beginFromCurrentState]) {
            webView.frame = frame
        }
    }
}

// MARK: - The tab bar's glass

/// Apple's own tab bar, and the + button in the same glass (iOS 26 on). A web
/// page can't bend what's behind it, nor do the bubble that swells under a
/// finger and magnifies the tabs it's dragged over. So on iPhone the bar is
/// drawn here, over the page, and the page's own bar goes invisible underneath.
/// That one keeps the +, the folding and VoiceOver; web/src/lib/nativeBar.ts
/// tells this one what to show, and hears which tab was picked.
///
/// It lives in this file, not in Plugins/, so the Xcode project needs no change.
@objc(OrbitGlassPlugin)
public class OrbitGlassPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitGlassPlugin"
    public let jsName = "OrbitGlass"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pictures", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise),
    ]

    private var barView: UIView?

    @objc func available(_ call: CAPPluginCall) {
        if #available(iOS 26.0, *) {
            call.resolve(["ok": true])
        } else {
            call.resolve(["ok": false])
        }
    }

    /// The tabs' icons and names and the +, drawn by the page in its own
    /// fonts: { tabs: [{ name, icon, iconOn, label, labelOn }], plus, scale },
    /// each a PNG as base64, `scale` pixels to the point of a 62-point bar.
    @objc func pictures(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else { return call.resolve() }
        let scale = CGFloat(call.getDouble("scale") ?? 3)
        func picture(_ any: Any?) -> UIImage? {
            guard let text = any as? String, let data = Data(base64Encoded: text) else { return nil }
            return UIImage(data: data, scale: scale)?.withRenderingMode(.alwaysTemplate)
        }
        let tabs = (call.getArray("tabs") ?? []).compactMap { $0 as? JSObject }.map {
            GlassTabBar.Pictures(name: $0["name"] as? String ?? "", icon: picture($0["icon"]), iconOn: picture($0["iconOn"]), label: picture($0["label"]), labelOn: picture($0["labelOn"]))
        }
        let plus = picture(call.getString("plus"))
        DispatchQueue.main.async {
            self.glass()?.setPictures(tabs, plus: plus)
            call.resolve()
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else { return call.resolve() }
        func number(_ key: String) -> CGFloat { CGFloat(call.getDouble(key) ?? 0) }
        let state = GlassTabBar.State(
            row: CGRect(x: number("x"), y: number("y"), width: number("w"), height: number("h")),
            rtl: call.getBool("rtl") ?? false,
            dark: call.getBool("dark") ?? true,
            folded: call.getBool("folded") ?? false,
            slot: call.getInt("slot") ?? -1,
            press: call.getString("press") ?? "",
            accent: UIColor(hex: call.getString("accent")) ?? .tintColor
        )
        DispatchQueue.main.async {
            self.glass()?.show(state)
            call.resolve()
        }
    }

    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if #available(iOS 26.0, *) { (self.barView as? GlassTabBar)?.hide() }
            call.resolve()
        }
    }

    @available(iOS 26.0, *)
    private func glass() -> GlassTabBar? {
        if let view = barView as? GlassTabBar { return view }
        guard let webView = bridge?.webView else { return nil }
        let view = GlassTabBar(frame: webView.bounds)
        view.onPick = { [weak self] in self?.notifyListeners("tab", data: ["index": $0]) }
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        // Right above the page, so the launch screen still covers it.
        webView.insertSubview(view, aboveSubview: webView.scrollView)
        barView = view
        return view
    }
}

@available(iOS 26.0, *)
final class GlassTabBar: UIView, UITabBarDelegate {
    struct Pictures {
        let name: String
        let icon, iconOn, label, labelOn: UIImage?
    }

    /// What the page's bar looks like now. `row` is the whole row, capsule to
    /// +, in the web view's points.
    struct State: Equatable {
        let row: CGRect
        let rtl, dark, folded: Bool
        let slot: Int
        let press: String
        let accent: UIColor
    }

    private final class Tab {
        let icon = UIImageView(), iconOn = UIImageView(), label = UIImageView(), labelOn = UIImageView()
        var all: [UIImageView] { [icon, iconOn, label, labelOn] }
    }

    /// Tells the page a tab was picked here.
    var onPick: ((Int) -> Void)?

    /// Everything's in here, laid out for a row 62 high and scaled to the one
    /// there is: the app's text size makes it bigger or smaller.
    private let holder = UIView()
    private let bar = UITabBar()
    private let plus = UIVisualEffectView(effect: UIGlassEffect(style: .regular))
    private let plusIcon = UIImageView()
    /// Folded to one tab, and on the way there and back. Apple's bar can't
    /// shrink to a button, so the same glass takes over from it.
    private let capsule = UIVisualEffectView(effect: UIGlassEffect(style: .regular))
    private let pill = UIView()
    private var tabs: [Tab] = []
    private var state: State?
    /// Picked here, and not yet lit by the page.
    private var picked: Int?
    private var folding = 0

    private let high: CGFloat = 62
    private let gap: CGFloat = 8

    override init(frame: CGRect) {
        super.init(frame: frame)
        // VoiceOver reads the page's own bar.
        accessibilityElementsHidden = true
        alpha = 0
        holder.layer.anchorPoint = .zero
        addSubview(holder)
        bar.delegate = self
        holder.addSubview(bar)
        for glass in [capsule, plus] {
            glass.cornerConfiguration = .capsule()
            glass.isUserInteractionEnabled = false
            holder.addSubview(glass)
        }
        capsule.alpha = 0
        pill.backgroundColor = UIColor { UIColor(white: 0, alpha: $0.userInterfaceStyle == .dark ? 0.45 : 0.08) }
        capsule.contentView.addSubview(pill)
        plusIcon.contentMode = .center
        plusIcon.tintColor = .label
        plus.contentView.addSubview(plusIcon)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code") }

    /// Only Apple's bar takes touches. The rest, and everything while it's
    /// folded, falls through to the page.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard let state, alpha == 1, !state.folded, bar.alpha == 1 else { return nil }
        let at = bar.convert(point, from: self)
        if platter.contains(at) { return bar.hitTest(at, with: event) }
        // With fewer tabs Apple's bar is shorter than the page's, which must
        // not answer for the empty part.
        let inRow = holder.convert(point, from: self)
        let page = holder.bounds.insetBy(dx: (high + gap) / 2, dy: 0).offsetBy(dx: (high + gap) / 2 * (state.rtl ? 1 : -1), dy: 0)
        return page.contains(inRow) ? self : nil
    }

    func setPictures(_ pictures: [Pictures], plus: UIImage?) {
        tabs.flatMap(\.all).forEach { $0.removeFromSuperview() }
        tabs = pictures.map { p in
            let tab = Tab()
            tab.icon.image = p.icon
            tab.iconOn.image = p.iconOn
            tab.label.image = p.label
            tab.labelOn.image = p.labelOn
            for view in tab.all {
                view.contentMode = .scaleAspectFit
                capsule.contentView.addSubview(view)
            }
            return tab
        }
        // One picture for a tab's icon and name: the name is in the app's font.
        bar.items = pictures.enumerated().map { i, p in
            let item = UITabBarItem(title: nil, image: Self.stack(p.icon, p.label), selectedImage: Self.stack(p.iconOn, p.labelOn))
            item.tag = i
            item.accessibilityLabel = p.name
            return item
        }
        plusIcon.image = plus
        if let state { UIView.performWithoutAnimation { self.lay(state) } }
    }

    private static let between: CGFloat = 4
    private static func stack(_ icon: UIImage?, _ label: UIImage?) -> UIImage? {
        guard let icon, let label else { return icon }
        let size = CGSize(width: max(icon.size.width, label.size.width), height: icon.size.height + between + label.size.height)
        let format = UIGraphicsImageRendererFormat()
        format.scale = icon.scale
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            icon.draw(at: CGPoint(x: (size.width - icon.size.width) / 2, y: 0))
            label.draw(at: CGPoint(x: (size.width - label.size.width) / 2, y: icon.size.height + between))
        }.withRenderingMode(.alwaysTemplate)
    }

    func show(_ next: State) {
        let last = state
        state = next
        if last?.dark != next.dark { overrideUserInterfaceStyle = next.dark ? .dark : .light }
        let still = alpha == 0 || last == nil || last?.row != next.row || UIAccessibility.isReduceMotionEnabled
        if still {
            UIView.performWithoutAnimation { self.lay(next) }
        } else {
            select(next)
            if last?.folded != next.folded {
                fold(next)
            } else {
                UIView.animate(springDuration: 0.45, bounce: 0.2, options: [.beginFromCurrentState]) { self.arrange(next) }
            }
        }
        if alpha < 1 {
            UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState]) { self.alpha = 1 }
        }
    }

    func hide() {
        guard alpha > 0 else { return }
        UIView.animate(withDuration: 0.15, delay: 0, options: [.beginFromCurrentState]) { self.alpha = 0 }
    }

    // MARK: - Tabs

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        let index = item.tag
        picked = index
        onPick?(index)
        // A page that stayed where it was has the last word.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
            guard let self, self.picked == index, let state = self.state else { return }
            self.picked = nil
            self.select(state)
        }
    }

    private func select(_ s: State) {
        // The page is a moment behind a tab picked here.
        if let picked, picked != s.slot { return }
        picked = nil
        bar.tintColor = s.accent
        let item = bar.items?.first { $0.tag == s.slot }
        if bar.selectedItem !== item { bar.selectedItem = item }
    }

    // MARK: - Layout

    /// The glass inside Apple's bar, which stands in from the bar's own edges.
    private var platter: CGRect {
        bar.subviews.map(\.frame).filter { $0.height > high / 2 }.max { $0.width < $1.width } ?? bar.bounds.insetBy(dx: 21, dy: 0)
    }

    private func lay(_ s: State) {
        folding += 1
        let unit = s.row.height / high
        holder.transform = .identity
        holder.bounds = CGRect(x: 0, y: 0, width: s.row.width / unit, height: high)
        holder.center = s.row.origin
        holder.transform = CGAffineTransform(scaleX: unit, y: unit)

        let open = holder.bounds.width - high - gap
        bar.semanticContentAttribute = s.rtl ? .forceRightToLeft : .forceLeftToRight
        select(s)
        // Asked for as wide as makes its glass fill the row, then moved so
        // that glass starts where the row does.
        bar.frame = CGRect(x: 0, y: 0, width: open + 42, height: 83)
        bar.layoutIfNeeded()
        let glass = platter
        bar.frame.origin = CGPoint(x: (s.rtl ? holder.bounds.width - glass.maxX : -glass.minX), y: -glass.minY)

        arrange(s)
        bar.alpha = s.folded ? 0 : 1
        capsule.alpha = s.folded ? 1 : 0
    }

    private func fold(_ s: State) {
        folding += 1
        let turn = folding
        UIView.performWithoutAnimation {
            // From wherever the last one got to, if that's still going.
            if bar.alpha == 1 { arrange(s, folded: false) }
            capsule.alpha = 1
            bar.alpha = 0
        }
        UIView.animate(springDuration: 0.45, bounce: 0.2, options: [.beginFromCurrentState]) {
            self.arrange(s)
        } completion: { _ in
            guard self.folding == turn, !s.folded else { return }
            // At once: two glasses over each other flash.
            UIView.performWithoutAnimation {
                self.bar.alpha = 1
                self.capsule.alpha = 0
            }
        }
    }

    /// The + and the capsule. Open, the capsule lies exactly on Apple's bar.
    private func arrange(_ s: State, folded: Bool? = nil) {
        let folded = folded ?? s.folded
        let wide = holder.bounds.width
        let glass = platter.offsetBy(dx: bar.frame.minX, dy: bar.frame.minY)
        place(plus, CGRect(x: s.rtl ? 0 : wide - high, y: 0, width: high, height: high), pressed: s.press == "plus")
        plusIcon.frame = CGRect(x: 0, y: 0, width: high, height: high)
        place(capsule, folded ? CGRect(x: s.rtl ? wide - high : 0, y: 0, width: high, height: high) : glass, pressed: s.press == "bar" && folded)

        guard !tabs.isEmpty else { return }
        let middles = middles(in: glass, rtl: s.rtl)
        let lit = max(s.slot, 0)
        let around = CGSize(width: 89, height: 54)
        pill.frame = folded
            ? CGRect(x: 4, y: 4, width: high - 8, height: high - 8)
            : CGRect(x: middles[min(lit, tabs.count - 1)] - around.width / 2, y: (glass.height - around.height) / 2, width: around.width, height: around.height)
        pill.layer.cornerRadius = pill.frame.height / 2
        pill.alpha = folded || s.slot < 0 ? 0 : 1

        for (i, tab) in tabs.enumerated() {
            let on = i == s.slot
            let shown = !folded || i == lit
            let middle = folded ? high / 2 : middles[i]
            let icon = tab.icon.image?.size ?? .zero
            let label = tab.label.image?.size ?? .zero
            // Icon and name are centred together; folded, the icon is alone.
            let top = folded ? (high - icon.height) / 2 : (glass.height - icon.height - Self.between - label.height) / 2
            for view in [tab.icon, tab.iconOn] {
                view.frame = CGRect(x: middle - icon.width / 2, y: top, width: icon.width, height: icon.height)
            }
            for view in [tab.label, tab.labelOn] {
                let size = view.image?.size ?? .zero
                view.frame = CGRect(x: middle - size.width / 2, y: top + icon.height + Self.between, width: size.width, height: size.height)
            }
            for view in [tab.icon, tab.label] {
                view.tintColor = .label
                view.alpha = shown && !on ? 1 : 0
            }
            for view in [tab.iconOn, tab.labelOn] {
                view.tintColor = s.accent
                view.alpha = shown && on ? 1 : 0
            }
            if folded { tab.label.alpha = 0; tab.labelOn.alpha = 0 }
        }
    }

    /// The middle of each tab along Apple's glass: where its pictures are, or
    /// where they'd be if they can't be found.
    private func middles(in glass: CGRect, rtl: Bool) -> [CGFloat] {
        var found: [UIImageView] = []
        func look(_ view: UIView) {
            if let picture = view as? UIImageView, picture.image != nil { found.append(picture) }
            view.subviews.forEach(look)
        }
        look(bar)
        // Twice each: as they are, and as the bubble shows them.
        let xs = found.suffix(tabs.count).map { $0.convert(CGPoint(x: $0.bounds.midX, y: 0), to: holder).x - glass.minX }
        if xs.count == tabs.count, zip(xs, xs.dropFirst()).allSatisfy({ rtl ? $0 > $1 : $0 < $1 }) { return Array(xs) }
        let each = glass.width / CGFloat(tabs.count)
        return tabs.indices.map { each * (CGFloat(rtl ? tabs.count - 1 - $0 : $0) + 0.5) }
    }

    /// Set through bounds and center: a frame means nothing while it's scaled.
    private func place(_ view: UIView, _ frame: CGRect, pressed: Bool) {
        view.bounds = CGRect(origin: .zero, size: frame.size)
        view.center = CGPoint(x: frame.midX, y: frame.midY)
        view.transform = pressed ? CGAffineTransform(scaleX: 1.08, y: 1.08) : .identity
    }
}

private extension UIColor {
    /// "#rrggbb"
    convenience init?(hex: String?) {
        guard let hex, hex.count == 7, let v = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
}
