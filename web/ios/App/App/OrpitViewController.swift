import Capacitor
import UIKit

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
    }

    /// How much of the screen the keyboard covers now; 0 when it's away.
    private var keyboardCover: CGFloat = 0

    override func viewDidLoad() {
        super.viewDidLoad()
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
