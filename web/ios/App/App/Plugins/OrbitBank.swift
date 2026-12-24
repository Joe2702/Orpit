import Capacitor
import UIKit

/// Handing over the ready-made Shortcuts automations: the one that passes bank
/// texts and bank apps' alerts to Orpit (web/src/lib/bankSetup.ts), and the one
/// for Apple Pay (web/src/lib/applePay.ts). The files come with the web build; iOS offers it to Shortcuts, which shows its own "Add
/// Shortcut" page. An automation has only travelled inside a shared shortcut
/// since iOS 27.
@objc(OrbitBankPlugin)
public class OrbitBankPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentInteractionControllerDelegate {
    public let identifier = "OrbitBankPlugin"
    public let jsName = "OrbitBank"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "add", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openShortcuts", returnType: CAPPluginReturnPromise),
    ]

    /// Kept while its menu is up: nothing else holds on to it.
    private var offer: UIDocumentInteractionController?

    @objc func check(_ call: CAPPluginCall) {
        if #available(iOS 27.0, *) {
            call.resolve(["supported": true])
        } else {
            call.resolve(["supported": false])
        }
    }

    @objc func add(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // Shortcuts names it after the file.
            let names = ["orpit-bank-payments": "Orpit bank payments", "orpit-apple-pay": "Orpit Apple Pay"]
            let which = call.getString("file") ?? "orpit-bank-payments"
            guard let view = self.bridge?.viewController?.view, let name = names[which],
                  let source = Bundle.main.url(forResource: which, withExtension: "shortcut", subdirectory: "public") else {
                call.resolve(["offered": false])
                return
            }
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(name).shortcut")
            do {
                try? FileManager.default.removeItem(at: file)
                try FileManager.default.copyItem(at: source, to: file)
            } catch {
                call.resolve(["offered": false])
                return
            }
            let menu = UIDocumentInteractionController(url: file)
            menu.delegate = self
            self.offer = menu
            let from = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 1, width: 1, height: 1)
            call.resolve(["offered": menu.presentOpenInMenu(from: from, in: view, animated: true)])
        }
    }

    @objc func openShortcuts(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: "shortcuts://automations") else {
                call.resolve(["opened": false])
                return
            }
            UIApplication.shared.open(url, options: [:]) { ok in call.resolve(["opened": ok]) }
        }
    }
}
