import AppIntents
import Foundation
import WidgetKit

// Sleep, between openings of the app: "Good night" and "I'm awake" from Siri,
// Control Center, a widget or a Focus, and last night as soon as Apple Health
// has it (App/SleepWatch.swift).
//
// Both of the first are queued with the time they were said (OrpitStore), and
// the app turns the pair into a night when it next opens
// (web/src/lib/bedtime.ts). The widgets work it out here too, by the same
// rules, so they're right before then.
//
// This file is compiled into both the app and the widget extension.

enum OrpitSleep {
    struct Night: Codable, Equatable {
        let hours: Double
        let bed: Date
        let wake: Date
    }

    /// Longer than this and "I'm awake" was forgotten; shorter, and it wasn't sleep.
    static let longest: TimeInterval = 16 * 3600
    static let shortest: TimeInterval = 15 * 60

    /// An hour in the afternoon isn't last night (web/src/lib/nights.ts, isNap).
    static func isNap(hours: Double, bed: Date) -> Bool {
        let h = hourOfDay(bed)
        return hours < 4 && h >= 9 && h < 20
    }

    static func hourOfDay(_ date: Date) -> Double {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        return Double(c.hour ?? 0) + Double(c.minute ?? 0) / 60
    }

    // MARK: - Good night, and up again

    /// What the app last wrote, then everything said since, in order.
    private static func replay(_ data: WidgetData?, _ queue: [[String: Any]], now: Date) -> (since: Date?, night: Night?) {
        var since = data?.sleep?.since.map { Date(timeIntervalSince1970: $0 / 1000) }
        var night: Night?
        for a in queue {
            guard let kind = a["kind"] as? String, let ms = (a["at"] as? NSNumber)?.doubleValue else { continue }
            let at = Date(timeIntervalSince1970: ms / 1000)
            if kind == "bed" {
                since = at
            } else if kind == "wake", let bed = since {
                since = nil
                let slept = at.timeIntervalSince(bed)
                if slept >= shortest, slept <= longest, !isNap(hours: slept / 3600, bed: bed) { night = Night(hours: slept / 3600, bed: bed, wake: at) }
            }
        }
        if let s = since, now.timeIntervalSince(s) > longest || s > now { since = nil }
        return (since, night)
    }

    /// When they said good night, while they're still asleep.
    static func since(data: WidgetData? = OrpitStore.readData(), queue: [[String: Any]] = OrpitStore.queued(), now: Date = Date()) -> Date? {
        replay(data, queue, now: now).since
    }

    @discardableResult
    static func goodNight() -> Bool {
        defer { changed() }
        return OrpitStore.append(kind: "bed", [:])
    }

    @discardableResult
    static func awake() -> Bool {
        defer { changed() }
        return OrpitStore.append(kind: "wake", [:])
    }

    static func changed() {
        WidgetCenter.shared.reloadAllTimelines()
        if #available(iOS 18.0, *) { ControlCenter.shared.reloadAllControls() }
    }

    // MARK: - The night Apple Health has

    private static let url = OrpitStore.file("night_v1.json")

    static func fromHealth() -> Night? {
        guard let url else { return nil }
        var out: Night?
        OrpitStore.coordinate(url, writing: false) { u in
            out = (try? Data(contentsOf: u)).flatMap { try? JSONDecoder().decode(Night.self, from: $0) }
        }
        return out
    }

    static func keep(_ night: Night?) {
        guard let url else { return }
        OrpitStore.coordinate(url, writing: true) { u in
            if let night, let bytes = try? JSONEncoder().encode(night) { try? bytes.write(to: u, options: .atomic) }
            else { try? FileManager.default.removeItem(at: u) }
        }
    }

    // MARK: - Last night, as a widget shows it

    struct Shown {
        let time: String
        let times: String?
        let score: Int?
    }

    /// The night that ended on `date`'s day: as the app has it, or, before it
    /// has been opened, as Apple Health or "I'm awake" does. Never yesterday's.
    static func lastNight(_ data: WidgetData, queue: [[String: Any]], on date: Date) -> Shown? {
        let day = OrpitDay.key(date)
        if data.day == day, let last = data.sleep?.last { return Shown(time: last, times: data.sleep?.times, score: data.sleep?.score) }
        let known = [fromHealth(), replay(data, queue, now: date).night].compactMap { $0 }
        guard let n = known.first(where: { OrpitDay.key($0.wake) == day }) else { return nil }
        return Shown(time: data.hm(n.hours), times: "\(data.clock(n.bed)) – \(data.clock(n.wake))", score: nil)
    }
}

extension WidgetData {
    /// "7h 12m", in the app's words and digits.
    func hm(_ hours: Double) -> String {
        let m = Int((hours * 60).rounded())
        let pattern = word("hm")
        let rest = (m % 60 < 10 ? num(0) : "") + num(m % 60)
        guard !pattern.isEmpty else { return "\(num(m / 60)):\(rest)" }
        return pattern.replacingOccurrences(of: "{h}", with: num(m / 60)).replacingOccurrences(of: "{m}", with: rest)
    }

    /// "11:50 PM", as the app writes times.
    func clock(_ date: Date) -> String {
        date.formatted(Date.FormatStyle(date: .omitted, time: .shortened, locale: locale.map(Locale.init(page:)) ?? .current))
    }
}

// MARK: - The buttons

/// "Good night" or "I'm awake" on the Sleep widget. Shortcuts has its own two
/// (App/SiriIntents.swift).
struct SleepButtonIntent: AppIntent {
    static let title: LocalizedStringResource = "Good night"
    static let isDiscoverable = false

    @Parameter(title: "Awake")
    var awake: Bool

    init() {}
    init(awake: Bool) { self.awake = awake }

    func perform() async throws -> some IntentResult {
        guard awake ? OrpitSleep.awake() : OrpitSleep.goodNight() else { throw OrpitIntentError.notSaved }
        return .result()
    }
}

/// The switch in Control Center: on at bedtime, off when they're up.
struct SleepingIntent: SetValueIntent {
    static let title: LocalizedStringResource = "Good night"
    static let isDiscoverable = false

    @Parameter(title: "Asleep")
    var value: Bool

    func perform() async throws -> some IntentResult {
        guard value != (OrpitSleep.since() != nil) else { return .result() }
        guard value ? OrpitSleep.goodNight() : OrpitSleep.awake() else { throw OrpitIntentError.notSaved }
        return .result()
    }
}
