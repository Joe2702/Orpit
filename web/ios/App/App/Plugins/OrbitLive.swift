import Capacitor

/// The bridge between the page and the workout shown outside it (Shared/
/// LiveWorkout.swift). Used by web/src/lib/liveSync.ts.
///
/// - set({ json }): show this workout on the Lock Screen, or bring it up to date.
/// - end(): it's over.
/// - take() / ack({ ids }): what was ticked or skipped out there since.
/// - a "live" event when something is, with the app open.
@objc(OrbitLivePlugin)
public class OrbitLivePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitLivePlugin"
    public let jsName = "OrbitLive"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "take", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque(), { _, observer, _, _, _ in
            guard let observer else { return }
            let plugin = Unmanaged<OrbitLivePlugin>.fromOpaque(observer).takeUnretainedValue()
            DispatchQueue.main.async { plugin.notifyListeners("live", data: [:]) }
        }, LiveStore.changed as CFString, nil, .deliverImmediately)
    }

    deinit {
        CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(), Unmanaged.passUnretained(self).toOpaque())
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let json = call.getString("json")?.data(using: .utf8), let workout = try? JSONDecoder().decode(LiveWorkout.self, from: json) else {
            return call.reject("json is required")
        }
        LiveStore.write(workout)
        WatchLink.shared.tell()
        Task {
            await WorkoutCard.show(workout, start: true)
            call.resolve()
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        LiveStore.forget()
        WatchLink.shared.tell()
        Task {
            await WorkoutCard.end()
            call.resolve()
        }
    }

    @objc func take(_ call: CAPPluginCall) {
        let bytes = try? JSONSerialization.data(withJSONObject: LiveStore.actions())
        call.resolve(["actions": bytes.flatMap { String(data: $0, encoding: .utf8) } ?? "[]"])
    }

    @objc func ack(_ call: CAPPluginCall) {
        LiveStore.ack(Set((call.getArray("ids") ?? []).compactMap { $0 as? String }))
        call.resolve()
    }
}
