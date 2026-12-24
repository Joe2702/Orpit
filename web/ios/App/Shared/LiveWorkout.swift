import ActivityKit
import AppIntents
import Foundation
import UserNotifications

// The workout going on (LiveData.swift), on the Lock Screen and in the Dynamic
// Island. A set ticked there, or on the watch, is taken off the front of its
// list and queued as an action; the page applies it when it's next awake,
// through the same code as a tap in the app.
//
// This file is compiled into both the app and the widget extension.

enum LiveStore {
    private static var url: URL? { OrpitStore.file("live_v1.json") }
    private static var queueURL: URL? { OrpitStore.file("live_queue_v1.json") }
    /// Posted across processes when something is ticked outside the page.
    static let changed = "com.orbit.app.live-changed"
    /// The notification the page books for the end of a rest (lib/notify.ts, REST_ID).
    static let restNotice = "1007"

    static func read() -> LiveWorkout? {
        guard let url else { return nil }
        var out: LiveWorkout?
        OrpitStore.coordinate(url, writing: false) { u in
            out = (try? Data(contentsOf: u)).flatMap { try? JSONDecoder().decode(LiveWorkout.self, from: $0) }
        }
        return out?.v == 1 ? out : nil
    }

    static func write(_ w: LiveWorkout?) {
        guard let url else { return }
        OrpitStore.coordinate(url, writing: true) { u in
            guard let w, let bytes = try? JSONEncoder().encode(w) else {
                try? FileManager.default.removeItem(at: u)
                return
            }
            try? bytes.write(to: u, options: .atomic)
        }
    }

    // MARK: - What was done outside, waiting for the page

    static func actions() -> [[String: Any]] {
        guard let url = queueURL else { return [] }
        var out: [[String: Any]] = []
        OrpitStore.coordinate(url, writing: false) { u in out = OrpitStore.read(u) }
        return out
    }

    static func ack(_ ids: Set<String>) {
        guard let url = queueURL else { return }
        OrpitStore.coordinate(url, writing: true) { u in
            OrpitStore.write(OrpitStore.read(u).filter { !ids.contains($0["id"] as? String ?? "") }, to: u)
        }
    }

    static func forget() {
        write(nil)
        guard let url = queueURL else { return }
        OrpitStore.coordinate(url, writing: true) { u in try? FileManager.default.removeItem(at: u) }
    }

    private static func queue(_ kind: String, at: Double, _ fields: [String: Any]) {
        guard let url = queueURL else { return }
        var action = fields
        action["id"] = UUID().uuidString
        action["kind"] = kind
        action["at"] = at.rounded()
        OrpitStore.coordinate(url, writing: true) { u in OrpitStore.write(OrpitStore.read(u) + [action], to: u) }
    }

    // MARK: - Doing it

    /// Tick the set shown. `set` is the one the button was drawn for, so a
    /// second tap before the card is redrawn can't tick the next one too.
    static func tick(_ set: String, at date: Date = Date()) async {
        let at = date.timeIntervalSince1970 * 1000
        guard let w = read()?.ticked(set, at: at) else { return await refresh() }
        write(w)
        queue("set", at: at, ["set": set])
        await moved(w)
    }

    /// Seconds more, or with 0, no more rest.
    static func rest(add seconds: Double, at date: Date = Date()) async {
        let at = date.timeIntervalSince1970 * 1000
        guard let w = read()?.rested(add: seconds, at: at) else { return await refresh() }
        write(w)
        queue("rest", at: at, ["until": w.rest.map { $0.until.rounded() as Any } ?? NSNull(), "total": w.rest?.total ?? 0])
        await moved(w)
    }

    /// Set by the app, which tells the watch (App/WatchLink.swift).
    nonisolated(unsafe) static var onMove: (() -> Void)?

    private static func moved(_ w: LiveWorkout) async {
        book(w)
        onMove?()
        await WorkoutCard.show(w)
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(changed as CFString), nil, nil, true)
    }

    /// Draw it again as it is: a tap on a card that was out of date.
    private static func refresh() async {
        if let w = read() { await WorkoutCard.show(w) }
    }

    /// "Rest is over", moved to when it's over now. The page books the first
    /// one; asleep, it can't move it.
    private static func book(_ w: LiveWorkout) {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [restNotice])
        guard let rest = w.rest else { return }
        let wait = rest.until / 1000 - Date().timeIntervalSince1970
        guard wait > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = w.word("restOver")
        content.body = w.word("restBody")
        content.sound = .default
        content.userInfo = ["cap_extra": ["screen": "wlive"]]
        center.add(UNNotificationRequest(identifier: restNotice, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
    }
}

// MARK: - The Live Activity

struct WorkoutAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var name: String
        var step: LiveWorkout.Step?
        var done: Int
        var total: Int
        /// "5 of 12 sets".
        var count: String
        var restUntil: Date?
        var restTotal: Double
    }

    let startedAt: Date
    let locale: String
    let rtl: Bool
    let t: [String: String]

    func word(_ key: String) -> String { t[key] ?? "" }
}

enum WorkoutCard {
    private static func state(_ w: LiveWorkout) -> WorkoutAttributes.ContentState {
        let until = w.rest.map { Date(timeIntervalSince1970: $0.until / 1000) }
        return .init(
            name: w.name, step: w.steps.first, done: w.done, total: w.total, count: w.count,
            restUntil: until.flatMap { $0 > Date() ? $0 : nil }, restTotal: max(1, w.rest?.total ?? 1))
    }

    /// Started, or brought up to date. Asked from the page while the app is
    /// open (iOS starts one only then) and from the buttons at any time.
    static func show(_ w: LiveWorkout, start: Bool = false) async {
        let state = state(w)
        // Drawn again by itself the moment the rest is over.
        let content = ActivityContent(state: state, staleDate: state.restUntil)
        let began = Date(timeIntervalSince1970: w.startedAt / 1000)
        var found = false
        for activity in Activity<WorkoutAttributes>.activities {
            // Another workout's, or this one's in another language.
            let mine = abs(activity.attributes.startedAt.timeIntervalSince(began)) < 1 && activity.attributes.t == w.t && activity.attributes.locale == w.locale
            if mine, !found, activity.activityState == .active || activity.activityState == .stale {
                found = true
                await activity.update(content)
            } else {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        guard start, !found, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        _ = try? Activity.request(attributes: WorkoutAttributes(startedAt: began, locale: w.locale, rtl: w.rtl, t: w.t), content: content)
    }

    static func end() async {
        for activity in Activity<WorkoutAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}

// MARK: - Its buttons

/// Run in the app's own process, woken for it if need be, without opening it.
struct TickSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Done"
    static let isDiscoverable = false

    @Parameter(title: "Set")
    var set: String

    init() {}
    init(set: String) { self.set = set }

    func perform() async throws -> some IntentResult {
        await LiveStore.tick(set)
        return .result()
    }
}

struct RestIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Rest"
    static let isDiscoverable = false

    /// Seconds to add; 0 ends the rest.
    @Parameter(title: "Seconds")
    var add: Int

    init() {}
    init(add: Int) { self.add = add }

    func perform() async throws -> some IntentResult {
        await LiveStore.rest(add: Double(add))
        return .result()
    }
}
