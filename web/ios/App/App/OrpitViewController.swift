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
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        NotificationCenter.default.addObserver(
            self, selector: #selector(keyboardWillChange(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(
            self, selector: #selector(keyboardWillChange(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    /// The web view shrinks to sit above the keyboard, as Android's
    /// adjustResize does, so the sheets and composers (laid out for that) keep
    /// their field and Save button in view. Left alone, WKWebView slides the
    /// whole page up under the status bar instead.
    @objc private func keyboardWillChange(_ note: Notification) {
        guard let webView = webView, let window = view.window else { return }
        let info = note.userInfo ?? [:]
        let end = (info[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue ?? .zero
        let hiding = note.name == UIResponder.keyboardWillHideNotification
        let keyboard = window.convert(end, from: nil)
        let covered = hiding ? 0 : max(0, window.bounds.maxY - keyboard.minY)
        var frame = window.bounds
        frame.size.height -= covered
        guard frame != webView.frame else { return }
        let duration = info[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25
        // What shows behind the (translucent, rounded) keyboard once the web
        // view no longer reaches the bottom: the page's own background, not
        // the window's black.
        window.backgroundColor = webView.underPageBackgroundColor
        UIView.animate(withDuration: duration, delay: 0, options: [.beginFromCurrentState]) {
            webView.frame = frame
        }
    }
}
