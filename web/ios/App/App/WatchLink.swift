import WatchConnectivity
import WidgetKit

/// The phone's end of the line to the Apple Watch app (Shared/WatchTalk.swift).
///
/// Started with the app, also when iOS starts it in the background because the
/// watch said something. Then there's no page, so what was done goes where the
/// widgets' and the Lock Screen's taps go (OrpitStore, LiveStore), and the page
/// applies it when it's next open.
final class WatchLink: NSObject, WCSessionDelegate {
    static let shared = WatchLink()

    private static let seenKey = "orpit_watch_seen"
    private var seen: [String] {
        get { UserDefaults.standard.stringArray(forKey: Self.seenKey) ?? [] }
        set { UserDefaults.standard.set(Array(newValue.suffix(300)), forKey: Self.seenKey) }
    }
    private var telling = false
    /// Acts are done one after the other, in the order they came.
    private var doing: Task<Void, Never>?

    func start() {
        guard WCSession.isSupported() else { return }
        LiveStore.onMove = { [weak self] in self?.tell() }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// Something the watch shows changed. Several changes at once are told once.
    func tell() {
        DispatchQueue.main.async {
            guard !self.telling, WCSession.isSupported() else { return }
            self.telling = true
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                self.telling = false
                let session = WCSession.default
                guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else { return }
                // Only the latest is kept, and it waits for the watch to be near.
                try? session.updateApplicationContext(WatchTalk.pack(self.news()))
            }
        }
    }

    private func news() -> WatchNews {
        let ticks = OrpitStore.queued().compactMap { a -> WatchNews.Tick? in
            guard a["kind"] as? String == "habit", let id = a["habitId"] as? String, let day = a["day"] as? String, let done = a["done"] as? Bool else { return nil }
            return .init(habitId: id, day: day, done: done)
        }
        return WatchNews(at: Date().timeIntervalSince1970 * 1000, data: OrpitStore.rawData(), ticks: ticks, live: LiveStore.read(), seen: Array(seen.suffix(100)))
    }

    /// Does what the watch says was done, once each, then `after`.
    private func take(_ said: [String: Any], after: @escaping () -> Void) {
        let acts = WatchTalk.acts(said)
        DispatchQueue.main.async {
            let before = self.doing
            self.doing = Task { @MainActor in
                await before?.value
                for act in acts where !self.seen.contains(act.id) {
                    if await self.does(act) { self.seen.append(act.id) }
                }
                if acts.contains(where: { $0.kind == .habit }) { WidgetCenter.shared.reloadAllTimelines() }
                after()
            }
        }
    }

    /// False if it couldn't be kept, so the watch says it again.
    private func does(_ act: WatchAct) async -> Bool {
        let at = Date(timeIntervalSince1970: act.at / 1000)
        switch act.kind {
        case .habit:
            // Signed out since: it's nobody's now.
            guard OrpitStore.rawData() != nil else { return true }
            return OrpitStore.setHabit(act.on, day: act.day, done: act.done)
        case .set: await LiveStore.tick(act.on, at: at)
        case .rest: await LiveStore.rest(add: act.add, at: at)
        }
        return true
    }

    // MARK: - WCSessionDelegate, called off the main thread

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) { tell() }
    func sessionWatchStateDidChange(_ session: WCSession) { tell() }
    func sessionDidBecomeInactive(_ session: WCSession) {}
    /// Another watch was put on.
    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        take(message) { replyHandler(WatchTalk.pack(self.news())) }
    }
    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        take(userInfo) { self.tell() }
    }
}
