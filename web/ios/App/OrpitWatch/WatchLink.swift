import WatchConnectivity

/// The watch's end of the line to the phone (Shared/WatchTalk.swift). It says
/// everything the phone isn't known to have, every time, and stops saying each
/// thing once the phone's news has it.
final class WatchLink: NSObject, WCSessionDelegate {
    static let shared = WatchLink()
    private let model = WatchModel.shared

    func start() {
        model.say = { [weak self] in self?.say() }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    /// Also with nothing to tell, to ask how things are.
    func say() {
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        guard session.isReachable else { return leave() }
        // Starts the phone's app in the background if it isn't running.
        session.sendMessage(WatchTalk.pack(model.acts), replyHandler: { [weak self] in self?.hear($0) }, errorHandler: { [weak self] _ in
            DispatchQueue.main.async { self?.leave() }
        })
    }

    /// The phone is out of reach: left for it, to be handed over when it's near.
    private func leave() {
        guard !model.acts.isEmpty else { return }
        let session = WCSession.default
        // The new one has everything the last one had.
        session.outstandingUserInfoTransfers.forEach { $0.cancel() }
        session.transferUserInfo(WatchTalk.pack(model.acts))
    }

    private func hear(_ said: [String: Any]) {
        guard let news = WatchTalk.news(said) else { return }
        DispatchQueue.main.async { self.model.hear(news) }
    }

    // MARK: - WCSessionDelegate, called off the main thread

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        hear(session.receivedApplicationContext)
        DispatchQueue.main.async { self.say() }
    }
    func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) { hear(context) }
    func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        DispatchQueue.main.async { self.say() }
    }
}
