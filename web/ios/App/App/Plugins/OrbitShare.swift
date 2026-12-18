import Capacitor
import UIKit

/// Sharing the monthly recap card straight into a story. Instagram and
/// Facebook take a story's background image from the pasteboard, under their
/// own keys, and open their story composer from a URL scheme; both want the
/// sharing app's Facebook App ID. Everything else (Snapchat, WhatsApp, a
/// story without an App ID) goes through the share sheet, from
/// web/src/lib/recapShare.ts. The schemes are listed under
/// LSApplicationQueriesSchemes in Info.plist, or canOpenURL always says no.
@objc(OrbitSharePlugin)
public class OrbitSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitSharePlugin"
    public let jsName = "OrbitShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "installed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "story", returnType: CAPPluginReturnPromise),
    ]

    /// The scheme that says each app is on the phone.
    private static let probe: [String: String] = [
        "instagram": "instagram-stories://share",
        "facebook": "facebook-stories://share",
        "snapchat": "snapchat://",
        "whatsapp": "whatsapp://send",
    ]

    /// Which of the apps are installed: { instagram: true, snapchat: false, … }.
    @objc func installed(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var out: [String: Bool] = [:]
            for (app, scheme) in Self.probe {
                out[app] = URL(string: scheme).map { UIApplication.shared.canOpenURL($0) } ?? false
            }
            call.resolve(out)
        }
    }

    /// Opens Instagram's or Facebook's story composer with `image` (a PNG, as
    /// base64) as the background. Resolves { opened: false } when the app
    /// isn't there or wouldn't open, so the page can fall back to the sheet.
    @objc func story(_ call: CAPPluginCall) {
        let app = call.getString("app") ?? ""
        let appId = call.getString("appId") ?? ""
        guard let base64 = call.getString("image"), let image = Data(base64Encoded: base64), !appId.isEmpty else {
            call.resolve(["opened": false])
            return
        }
        let url: URL?
        let item: [String: Any]
        switch app {
        case "instagram":
            url = URL(string: "instagram-stories://share?source_application=\(appId)")
            item = ["com.instagram.sharedSticker.backgroundImage": image]
        case "facebook":
            url = URL(string: "facebook-stories://share")
            item = ["com.facebook.sharedSticker.backgroundImage": image, "com.facebook.sharedSticker.appID": appId]
        default:
            call.resolve(["opened": false])
            return
        }
        DispatchQueue.main.async {
            guard let url, UIApplication.shared.canOpenURL(url) else {
                call.resolve(["opened": false])
                return
            }
            // Only for five minutes, so the card doesn't linger on the pasteboard.
            UIPasteboard.general.setItems([item], options: [.expirationDate: Date().addingTimeInterval(300)])
            UIApplication.shared.open(url, options: [:]) { ok in
                call.resolve(["opened": ok])
            }
        }
    }
}
