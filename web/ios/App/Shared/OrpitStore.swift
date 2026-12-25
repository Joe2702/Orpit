import Foundation

// What the app and its widgets share: the App Group container.
//
// The app writes what the widgets show into it: one JSON, worked out and
// worded by web/src/lib/widgetData.ts, the same one the Android widgets read.
// The widgets and Siri write what the person did (a habit ticked, an expense
// logged, a task added) into a queue beside it, and the app applies the queue
// the next time it opens or comes back (web/src/lib/widgetQueue.ts).
//
// Files rather than UserDefaults, read and written under NSFileCoordinator:
// two processes (the app and the widget extension) change the queue, and a
// read-modify-write on shared defaults can lose an entry between them.
//
// This file is compiled into the app and the widget extension, and into the
// watch app, which has no App Group but reads the same JSON (WatchTalk.swift).

enum OrpitStore {
    /// "group." and the app's id (group.com.orbit.app), as the entitlements
    /// say. Both Info.plists carry it as OrpitAppGroup, built from the same
    /// ORPIT_BUNDLE_ID setting as the entitlements, so it can't drift from
    /// them even if the Bundle Identifier is edited by hand. Worked out from
    /// this bundle's own id only for a build without the key.
    static let group: String = {
        if let g = Bundle.main.object(forInfoDictionaryKey: "OrpitAppGroup") as? String, g.hasPrefix("group."), !g.contains("$(") {
            return g
        }
        let id = Bundle.main.bundleIdentifier ?? "com.orbit.app"
        return "group." + (id.hasSuffix(".widgets") ? String(id.dropLast(".widgets".count)) : id)
    }()
    /// Posted across processes when the queue grows, so an open app applies it at once.
    static let queueChanged = "com.orbit.app.queue-changed"

    private static var container: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }
    private static var dataURL: URL? { file("widget_v2.json") }
    private static var queueURL: URL? { file("queue_v1.json") }

    /// A file both the app and its widgets can reach; nil without the App Group.
    static func file(_ name: String) -> URL? { container?.appendingPathComponent(name) }

    // MARK: - What the widgets show

    /// Store the app's JSON. False when there's no App Group (the capability isn't on yet).
    @discardableResult
    static func writeData(_ json: String) -> Bool {
        guard let url = dataURL, let bytes = json.data(using: .utf8) else { return false }
        var ok = false
        coordinate(url, writing: true) { u in
            ok = (try? bytes.write(to: u, options: .atomic)) != nil
        }
        return ok
    }

    /// As the page wrote it: the watch reads it for itself.
    static func rawData() -> Data? {
        guard let url = dataURL else { return nil }
        var out: Data?
        coordinate(url, writing: false) { u in out = try? Data(contentsOf: u) }
        return out
    }

    static func readData() -> WidgetData? { rawData().flatMap(WidgetData.read) }

    // MARK: - What the person did, waiting for the app

    /// Everything queued, oldest first, left in place.
    static func queued() -> [[String: Any]] {
        guard let url = queueURL else { return [] }
        var out: [[String: Any]] = []
        coordinate(url, writing: false) { u in out = read(u) }
        return out
    }

    /// Add one action: a habit's new state, an expense or a task. False when
    /// it couldn't be stored (no App Group: the capability isn't on, or its
    /// name doesn't match), so Siri never says "Logged" for nothing.
    @discardableResult
    static func append(kind: String, _ fields: [String: Any]) -> Bool {
        guard let url = queueURL else { return false }
        var action = fields
        // The id is what makes applying it idempotent: the app remembers the
        // ids it has applied and skips one it sees again.
        action["id"] = UUID().uuidString
        action["kind"] = kind
        action["at"] = Int64(Date().timeIntervalSince1970 * 1000)
        var ok = false
        coordinate(url, writing: true) { u in
            var q = read(u)
            // A phone that never opens Orpit mustn't grow the file forever.
            if q.count >= 500 { q.removeFirst(q.count - 499) }
            q.append(action)
            ok = write(q, to: u)
        }
        guard ok else { return false }
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(queueChanged as CFString), nil, nil, true)
        return true
    }

    /// Everything queued, as a JSON array. Left in place: the app removes each
    /// action once it's applied (ack), so one taken by an app that then dies
    /// before applying it comes back next time rather than being lost.
    static func takeQueue() -> String {
        let out = queued()
        guard let bytes = try? JSONSerialization.data(withJSONObject: out), let s = String(data: bytes, encoding: .utf8) else { return "[]" }
        return s
    }

    /// Remove actions the app has applied (or given up on), by id.
    static func ack(_ ids: Set<String>) {
        guard let url = queueURL, !ids.isEmpty else { return }
        coordinate(url, writing: true) { u in
            let q = read(u)
            let left = q.filter { !ids.contains($0["id"] as? String ?? "") }
            if left.count != q.count { write(left, to: u) }
        }
    }

    /// Signing out: the queue and what the widgets show, gone, so nothing of
    /// one account's reaches the next or stays on the Home Screen.
    static func clear() {
        for url in [queueURL, dataURL, file("night_v1.json")].compactMap({ $0 }) {
            coordinate(url, writing: true) { u in try? FileManager.default.removeItem(at: u) }
        }
    }

    // MARK: - Habits, as the widget should show them

    /// Whether a habit is ticked on `day`: what the app last said, then
    /// whatever was tapped or said to Siri since, in order.
    static func isDone(_ habitID: String, day: String, data: WidgetData? = readData(), queue: [[String: Any]] = queued()) -> Bool {
        // The app's "done" is only true on the day it was written.
        var done = data?.day == day && (data?.habits.list.first(where: { $0.id == habitID })?.done ?? false)
        for a in queue where a["kind"] as? String == "habit" && a["habitId"] as? String == habitID && a["day"] as? String == day {
            done = a["done"] as? Bool ?? done
        }
        return done
    }

    /// Set a habit's state for a day. The app gets the state to end in, not a
    /// toggle, so applying it twice can't undo it.
    @discardableResult
    static func setHabit(_ habitID: String, day: String, done: Bool) -> Bool {
        append(kind: "habit", ["habitId": habitID, "day": day, "done": done])
    }

    // MARK: - Files

    static func coordinate(_ url: URL, writing: Bool, _ body: (URL) -> Void) {
        let c = NSFileCoordinator()
        var error: NSError?
        if writing {
            c.coordinate(writingItemAt: url, options: .forMerging, error: &error, byAccessor: body)
        } else {
            c.coordinate(readingItemAt: url, options: [], error: &error, byAccessor: body)
        }
    }

    static func read(_ url: URL) -> [[String: Any]] {
        guard let bytes = try? Data(contentsOf: url),
              let v = try? JSONSerialization.jsonObject(with: bytes) as? [[String: Any]] else { return [] }
        return v
    }

    @discardableResult
    static func write(_ q: [[String: Any]], to url: URL) -> Bool {
        guard let bytes = try? JSONSerialization.data(withJSONObject: q) else { return false }
        return (try? bytes.write(to: url, options: .atomic)) != nil
    }
}

/// Today's date as the app writes it: YYYY-MM-DD on the Gregorian calendar, in
/// the phone's time zone, whatever calendar the phone is set to.
enum OrpitDay {
    private static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .current
        return c
    }

    static func key(_ date: Date = Date()) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    /// Sunday = 0, as the habits' `days` mask counts.
    static func weekday(_ date: Date = Date()) -> Int {
        calendar.component(.weekday, from: date) - 1
    }

    /// The first moment of the next day, when the widgets turn over.
    static func nextDay(after date: Date = Date()) -> Date {
        let start = calendar.startOfDay(for: date)
        return calendar.date(byAdding: .day, value: 1, to: start) ?? date.addingTimeInterval(86_400)
    }
}

/// The app's JSON (web/src/lib/widgetData.ts). Optional where an older app
/// version may not have written it yet.
struct WidgetData: Decodable {
    struct Habit: Decodable {
        let id: String?
        let name: String
        /// Sun..Sat, "1" where the habit is due.
        let days: String
        let done: Bool
    }
    struct Habits: Decodable {
        let list: [Habit]
    }
    struct Money: Decodable {
        let spent: String?
        let budgetPct: Int?
        let budgetText: String?
        /// "E£ 120 a day left to spend".
        let safe: String?
        /// Safe to spend this month, as a figure; null without a basis for it.
        let left: String?
        let over: Bool?
    }
    struct Category: Decodable {
        /// What the app files it under.
        let name: String
        /// What the person reads.
        let label: String
    }

    struct Sleep: Decodable {
        /// The night that ended on `day`: "7h 12m"; null until it's in.
        let last: String?
        let times: String?
        let score: Int?
        let avg: String
        let series: [Double]
        let labels: [String]
        /// "In bed by 11:30 PM", and that as an hour of the day.
        let bed: String?
        let bedH: Double?
        let goal: Double?
        /// When they said good night, in ms (web/src/lib/bedtime.ts).
        let since: Double?
        let usual: Double?
        /// Apple Health is connected; they want the morning message.
        let health: Bool?
        let morning: Bool?
    }

    let v: Int
    let day: String
    let digits: String?
    let rtl: Bool?
    let t: [String: String]
    let habits: Habits
    let money: Money?
    let sleep: Sleep?
    /// ISO code of the home currency, for Siri's reply.
    let currency: String?
    let locale: String?
    let cats: [Category]?

    static func read(_ bytes: Data) -> WidgetData? {
        let d = try? JSONDecoder().decode(WidgetData.self, from: bytes)
        return d?.v == 2 ? d : nil
    }

    /// One of the app's words, or "" before it has written them.
    func word(_ key: String) -> String { t[key] ?? "" }

    /// A count in the digits the person chose (٣ or 3).
    func num(_ n: Int) -> String {
        OrpitDigits.shape(String(n), digits)
    }
}

/// The digits the person reads: ٣ or 3.
enum OrpitDigits {
    static func shape(_ s: String, _ digits: String?) -> String {
        guard digits == "arab" else { return s }
        let arabic = Array("٠١٢٣٤٥٦٧٨٩")
        return String(s.map { c in c.wholeNumberValue.map { arabic[$0] } ?? c })
    }
}

extension Locale {
    /// The page's language ("ar-EG-u-nu-arab"), in Apple's own spelling. Its
    /// running clocks misread the web's: they count "1.0:14.0".
    init(page tag: String) {
        self.init(identifier: tag.replacingOccurrences(of: "-u-nu-", with: "@numbers=").replacingOccurrences(of: "-", with: "_"))
    }
}

/// A habit due today, as a widget shows it.
struct TodayHabit: Identifiable, Hashable {
    let id: String
    let name: String
    let done: Bool
}

extension WidgetData {
    /// The habits due on `date`, ticked as the app last said (only if that was
    /// the same day) and as tapped since. Habits without an id (an older app
    /// version) can't be ticked from here, so they're left out.
    func habits(on date: Date, queue: [[String: Any]]) -> [TodayHabit] {
        let dow = OrpitDay.weekday(date)
        let day = OrpitDay.key(date)
        return habits.list.compactMap { h in
            guard let id = h.id else { return nil }
            let mask = Array(h.days)
            guard mask.count == 7, mask[dow] == "1" else { return nil }
            return TodayHabit(id: id, name: h.name, done: OrpitStore.isDone(id, day: day, data: self, queue: queue))
        }
    }
}
