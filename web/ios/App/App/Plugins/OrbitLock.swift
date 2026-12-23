import Capacitor
import LocalAuthentication

/// App lock: the phone's own unlock, asked for by Orpit. The iOS side of
/// web/android/.../OrbitLock.java, with the same JS API (web/src/lib/appLock.ts).
///
/// Face ID, Touch ID or, when those fail or aren't set up, the phone's
/// passcode. Orpit never sees any of it; it only learns whether the person
/// passed. No PIN of its own: one more code to forget is how people get locked
/// out of their own data.
@objc(OrbitLockPlugin)
public class OrbitLockPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitLockPlugin"
    public let jsName = "OrbitLock"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unlock", returnType: CAPPluginReturnPromise),
    ]

    /// Whether the phone has a passcode (and so anything) to ask for, and
    /// which biometry it has: "face", "touch", "optic" or "none".
    @objc func available(_ call: CAPPluginCall) {
        let context = LAContext()
        var error: NSError?
        let ok = context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error)
        let biometry: String
        switch context.biometryType {
        case .faceID: biometry = "face"
        case .touchID: biometry = "touch"
        case .opticID: biometry = "optic"
        default: biometry = "none"
        }
        call.resolve(["available": ok, "biometry": biometry])
    }

    /// Show the system prompt. Resolves { ok } either way; cancelling is not an
    /// error. On a phone with no passcode there is nothing to show, and it says
    /// so with { noScreenLock }.
    @objc func unlock(_ call: CAPPluginCall) {
        let reason = call.getString("reason") ?? "Your money and habits are behind this."
        let context = LAContext()
        var problem: NSError?
        if !context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &problem),
           problem?.domain == LAError.errorDomain,
           problem?.code == LAError.Code.passcodeNotSet.rawValue {
            call.resolve(["ok": false, "noScreenLock": true])
            return
        }
        // The passcode as the way out when Face ID fails, as Android's
        // DEVICE_CREDENTIAL is: being locked out of your own data is worse.
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, error in
            // Held until the answer: a context freed mid-prompt cancels it.
            context.invalidate()
            var out: [String: Any] = ["ok": ok]
            if let error, !ok { out["message"] = error.localizedDescription }
            call.resolve(out)
        }
    }
}
