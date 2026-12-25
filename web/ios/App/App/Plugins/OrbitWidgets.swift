import AppIntents
import Capacitor
import WidgetKit

/// The bridge between the web layer and the widgets and Siri, through the
/// App Group (OrpitStore). Used by web/src/lib/widget.ts and widgetQueue.ts.
///
/// - setData({ json }): what the widgets show; reloads them.
/// - takeQueue(): what was ticked in a widget or said to Siri since, as a
///   JSON array. It stays queued until ack({ ids }), once applied.
/// - clear(): the queue and the widgets' data removed (signing out).
/// - a "queue" event when something is queued while the app is open.
@objc(OrbitWidgetsPlugin)
public class OrbitWidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitWidgetsPlugin"
    public let jsName = "OrbitWidgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setData", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeQueue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    private var lastData: String?

    override public func load() {
        // Siri runs an intent inside the app when the app is already running,
        // and a widget's in the extension: either way the queue grows behind
        // the web layer's back, so it's told.
        let center = CFNotificationCenterGetDarwinNotifyCenter()
        let observer = Unmanaged.passUnretained(self).toOpaque()
        CFNotificationCenterAddObserver(center, observer, { _, observer, _, _, _ in
            guard let observer else { return }
            let plugin = Unmanaged<OrbitWidgetsPlugin>.fromOpaque(observer).takeUnretainedValue()
            DispatchQueue.main.async { plugin.notifyListeners("queue", data: [:]) }
        }, OrpitStore.queueChanged as CFString, nil, .deliverImmediately)
    }

    deinit {
        CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque())
    }

    @objc func setData(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("json is required")
            return
        }
        // The app writes on every change of state; the widgets only need
        // reloading (a budgeted operation) when what they show changed.
        if json == lastData {
            call.resolve(["ok": true])
            return
        }
        let ok = OrpitStore.writeData(json)
        if ok {
            lastData = json
            OrpitSleep.changed()
            WatchLink.shared.tell()
            SleepWatch.shared.refresh()
            // Siri learns the habits' names for "Check off Read in Orpit".
            OrpitShortcuts.updateAppShortcutParameters()
        }
        call.resolve(["ok": ok])
    }

    @objc func takeQueue(_ call: CAPPluginCall) {
        call.resolve(["queue": OrpitStore.takeQueue()])
    }

    @objc func ack(_ call: CAPPluginCall) {
        let ids = (call.getArray("ids") ?? []).compactMap { $0 as? String }
        OrpitStore.ack(Set(ids))
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        OrpitStore.clear()
        lastData = nil
        OrpitSleep.changed()
        WatchLink.shared.tell()
        SleepWatch.shared.refresh()
        call.resolve()
    }
}
