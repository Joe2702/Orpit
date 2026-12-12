import Capacitor
import UIKit

/// The phone's text size (Settings › Display & Brightness › Text Size, or
/// Accessibility's larger sizes), handed to the web layer to apply itself:
/// WKWebView doesn't follow Dynamic Type on its own. The iOS side of
/// OrbitText.java; web/src/lib/textScale.ts applies the scale.
@objc(OrbitTextPlugin)
public class OrbitTextPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitTextPlugin"
    public let jsName = "OrbitText"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "fontScale", returnType: CAPPluginReturnPromise),
    ]

    /// The body text's size at the phone's setting over its default 17 pt:
    /// 1 at the default Large, about 0.82 at the smallest, 1.35 at the largest
    /// standard size and up to 3.1 with the accessibility sizes (the web
    /// layer caps what it applies).
    @objc func fontScale(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["fontScale": Self.scale(for: UIApplication.shared.preferredContentSizeCategory)])
        }
    }

    static func scale(for category: UIContentSizeCategory) -> Double {
        let traits = UITraitCollection(preferredContentSizeCategory: category)
        let body = UIFontMetrics(forTextStyle: .body).scaledValue(for: 17, compatibleWith: traits)
        return Double(body / 17)
    }
}
