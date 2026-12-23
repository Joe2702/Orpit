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

/// Apple's own Liquid Glass for the tab bar and the + button (iOS 26 on). A web
/// page can blur what's behind it but not bend it along the rim, so on iPhone
/// the bar is drawn here, over the page, and the page's own bar goes invisible
/// underneath. It only draws: every touch goes through it to the page's bar,
/// which keeps the taps, the dragging, the folding and VoiceOver.
/// web/src/lib/nativeBar.ts tells it what to show.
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
    /// fonts: { tabs: [{ icon, iconOn, label, labelOn }], plus, scale }, each
    /// a PNG as base64, `scale` pixels to the point.
    @objc func pictures(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else { return call.resolve() }
        let scale = CGFloat(call.getDouble("scale") ?? 3)
        func picture(_ any: Any?) -> UIImage? {
            guard let text = any as? String, let data = Data(base64Encoded: text) else { return nil }
            return UIImage(data: data, scale: scale)?.withRenderingMode(.alwaysTemplate)
        }
        let tabs = (call.getArray("tabs") ?? []).compactMap { $0 as? JSObject }.map {
            GlassTabBar.Pictures(icon: picture($0["icon"]), iconOn: picture($0["iconOn"]), label: picture($0["label"]), labelOn: picture($0["labelOn"]))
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
            drag: call.getDouble("drag").map { CGFloat($0) },
            press: call.getString("press") ?? "",
            ink: UIColor(hex: call.getString("ink")) ?? .label,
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
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        // Right above the page, so the launch screen still covers it.
        webView.insertSubview(view, aboveSubview: webView.scrollView)
        barView = view
        return view
    }
}

@available(iOS 26.0, *)
final class GlassTabBar: UIView {
    struct Pictures {
        let icon, iconOn, label, labelOn: UIImage?
    }

    /// What the page's bar looks like now. `row` is the whole row, capsule to
    /// +, in the web view's points; `drag` is how far along the capsule the lit
    /// tab's pill is being held, if it is.
    struct State: Equatable {
        let row: CGRect
        let rtl, dark, folded: Bool
        let slot: Int
        let drag: CGFloat?
        let press: String
        let ink, accent: UIColor
    }

    private final class Tab {
        let icon = UIImageView(), iconOn = UIImageView(), label = UIImageView(), labelOn = UIImageView()
        var all: [UIImageView] { [icon, iconOn, label, labelOn] }
    }

    private let capsule = UIVisualEffectView()
    private let plus = UIVisualEffectView()
    private let pill = UIView()
    private let plusIcon = UIImageView()
    private var tabs: [Tab] = []
    private var state: State?

    override init(frame: CGRect) {
        super.init(frame: frame)
        // Only a picture: touches and VoiceOver belong to the page's own bar.
        isUserInteractionEnabled = false
        accessibilityElementsHidden = true
        alpha = 0
        for glass in [capsule, plus] {
            glass.cornerConfiguration = .capsule()
            addSubview(glass)
        }
        capsule.contentView.addSubview(pill)
        plusIcon.contentMode = .center
        plus.contentView.addSubview(plusIcon)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("made in code") }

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
        plusIcon.image = plus
        if let state { UIView.performWithoutAnimation { self.arrange(state) } }
    }

    func show(_ next: State) {
        let last = state
        state = next
        // The clear glass, dimmed a little so the names stay readable over
        // whatever scrolls beneath.
        if last?.dark != next.dark {
            overrideUserInterfaceStyle = next.dark ? .dark : .light
            for glass in [capsule, plus] {
                let effect = UIGlassEffect(style: .clear)
                effect.tintColor = next.dark ? UIColor(white: 0.22, alpha: 0.5) : UIColor(white: 0.45, alpha: 0.14)
                glass.effect = effect
            }
            pill.backgroundColor = UIColor(white: 0, alpha: next.dark ? 0.32 : 0.08)
        }
        let still = alpha == 0 || last == nil || last?.row != next.row || UIAccessibility.isReduceMotionEnabled
        if still {
            UIView.performWithoutAnimation { self.arrange(next) }
        } else {
            // The pill keeps up with the finger, and springs everywhere else.
            let held = next.drag != nil && last?.drag != nil
            UIView.animate(springDuration: held ? 0.12 : 0.45, bounce: held ? 0 : 0.2, options: [.beginFromCurrentState]) {
                self.arrange(next)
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

    /// The page's own measurements (App.tsx, TabBar): a 62-point row with 8
    /// between the capsule and the +, and the pill 5 in from its tab's edges.
    private func arrange(_ s: State) {
        let height = s.row.height
        let unit = height / 62
        let open = s.row.width - height - 8 * unit
        let width = s.folded ? height : open
        place(plus, CGRect(x: s.rtl ? s.row.minX : s.row.maxX - height, y: s.row.minY, width: height, height: height), pressed: s.press == "plus", by: 1.08)
        place(capsule, CGRect(x: s.rtl ? s.row.maxX - width : s.row.minX, y: s.row.minY, width: width, height: height), pressed: s.press == "bar", by: s.folded ? 1.08 : 1.02)
        plusIcon.frame = CGRect(x: 0, y: 0, width: height, height: height)
        plusIcon.tintColor = s.ink

        guard !tabs.isEmpty else { return }
        let each = open / CGFloat(tabs.count)
        let left = { (i: Int) in each * CGFloat(s.rtl ? self.tabs.count - 1 - i : i) }
        let inset = 5 * unit
        let pillX = s.drag ?? (s.slot >= 0 ? left(s.slot) + inset : inset)
        pill.transform = .identity
        pill.frame = CGRect(x: s.folded ? inset : pillX, y: inset, width: s.folded ? height - 2 * inset : each - 2 * inset, height: height - 2 * inset)
        pill.layer.cornerRadius = pill.frame.height / 2
        pill.alpha = s.folded || s.slot < 0 ? 0 : 1
        if s.drag != nil { pill.transform = CGAffineTransform(scaleX: 1.08, y: 1.08) }

        // While it's dragged, the tab under the pill is the lit one.
        let lit = s.drag == nil ? s.slot : tabs.indices.min { abs(left($0) + inset - pillX) < abs(left($1) + inset - pillX) } ?? s.slot
        for (i, tab) in tabs.enumerated() {
            let on = i == lit
            let shown = !s.folded || i == max(s.slot, 0)
            let middle = s.folded ? height / 2 : left(i) + each / 2
            let icon = tab.icon.image?.size ?? .zero
            let label = tab.label.image?.size ?? .zero
            let gap = 4 * unit
            // Icon and name are centred together; folded, the icon is alone.
            let top = s.folded ? (height - icon.height) / 2 : (height - icon.height - gap - label.height) / 2
            for view in [tab.icon, tab.iconOn] {
                view.frame = CGRect(x: middle - icon.width / 2, y: top, width: icon.width, height: icon.height)
            }
            let room = min(max(label.width, tab.labelOn.image?.size.width ?? 0), each)
            for view in [tab.label, tab.labelOn] {
                view.frame = CGRect(x: middle - room / 2, y: top + icon.height + gap, width: room, height: label.height)
            }
            for view in [tab.icon, tab.label] {
                view.tintColor = s.ink
                view.alpha = shown && !on ? 1 : 0
            }
            for view in [tab.iconOn, tab.labelOn] {
                view.tintColor = s.accent
                view.alpha = shown && on ? 1 : 0
            }
            if s.folded { tab.label.alpha = 0; tab.labelOn.alpha = 0 }
        }
    }

    /// Set through bounds and center: a frame means nothing while it's scaled.
    private func place(_ view: UIView, _ frame: CGRect, pressed: Bool, by scale: CGFloat) {
        view.bounds = CGRect(origin: .zero, size: frame.size)
        view.center = CGPoint(x: frame.midX, y: frame.midY)
        view.transform = pressed ? CGAffineTransform(scaleX: scale, y: scale) : .identity
    }
}

private extension UIColor {
    /// "#rrggbb"
    convenience init?(hex: String?) {
        guard let hex, hex.count == 7, let v = UInt32(hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
}
