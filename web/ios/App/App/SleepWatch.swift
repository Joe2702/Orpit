import HealthKit
import UIKit
import UserNotifications

/// Last night, as soon as Apple Health has it, with Orpit closed: iOS wakes
/// the app when a watch or a sleep app writes sleep. The widgets show it, a
/// morning message says how it went, and the app is told to bring it into the
/// account the next time it's open (the page holds the account, so only it
/// can save anything).
///
/// Only once they've connected Apple Health in Orpit (`health` in the
/// widgets' data), and it never asks for anything itself. Without the
/// background-delivery entitlement iOS just doesn't wake it: it then reads
/// when the app opens.
final class SleepWatch {
    static let shared = SleepWatch()

    private let store = HKHealthStore()
    private let sleep = HKCategoryType(.sleepAnalysis)
    private var query: HKObserverQuery?

    /// The message's id. The ones from 5000 ask about a night that nothing measured (web/src/lib/notify.ts).
    private static let message = "5100"
    private static let asks = Set((5000...5006).map(String.init))
    private static let daySaid = "orpitNightDay"
    private static let timeSaid = "orpitNightAt"

    /// At launch, and whenever the app has written what the widgets show.
    func refresh() {
        guard HKHealthStore.isHealthDataAvailable() else { return }
        let data = OrpitStore.readData()
        guard data?.sleep?.health == true else { return stop() }
        // Opened, and it's there: nothing left to say.
        if data?.sleep?.last != nil, data?.day == OrpitDay.key() {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.message])
        }
        start()
    }

    private func start() {
        guard query == nil else { return }
        let q = HKObserverQuery(sampleType: sleep, predicate: nil) { [weak self] _, done, error in
            // iOS stops waking an app that doesn't say it's done.
            guard error == nil, let self else { return done() }
            self.read(then: done)
        }
        query = q
        store.execute(q)
        store.enableBackgroundDelivery(for: sleep, frequency: .immediate) { _, _ in }
    }

    private func stop() {
        guard let q = query else { return }
        query = nil
        store.stop(q)
        store.disableBackgroundDelivery(for: sleep) { _, _ in }
        OrpitSleep.keep(nil)
    }

    private func read(then done: @escaping () -> Void) {
        let now = Date()
        let from = now.addingTimeInterval(-36 * 3600)
        let order = NSSortDescriptor(key: HKSampleSortIdentifierStartDate, ascending: true)
        let q = HKSampleQuery(sampleType: sleep, predicate: HKQuery.predicateForSamples(withStart: from, end: nil), limit: HKObjectQueryNoLimit, sortDescriptors: [order]) { [weak self] _, samples, _ in
            guard let self, let night = Self.lastNight((samples ?? []).compactMap { $0 as? HKCategorySample }, now: now) else { return done() }
            let before = OrpitSleep.fromHealth()
            guard before != night else { return done() }
            OrpitSleep.keep(night)
            OrpitStore.append(kind: "health", [:])
            OrpitSleep.changed()
            DispatchQueue.main.async {
                self.say(night, then: done)
            }
        }
        store.execute(q)
    }

    // MARK: - The night

    private struct Stretch {
        let start: Date
        let end: Date
        let asleep: Bool
    }

    /// The night that ended today, put together as the app does it
    /// (web/src/lib/health.ts, nightsFromStages): one app's samples, split
    /// where there's a gap of two hours, or four in the middle of the night.
    /// Only a measured one: time in bed isn't news.
    static func lastNight(_ samples: [HKCategorySample], now: Date) -> OrpitSleep.Night? {
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        var bySource: [String: [Stretch]] = [:]
        for s in samples where s.endDate > s.startDate {
            bySource[s.sourceRevision.source.bundleIdentifier, default: []].append(Stretch(start: s.startDate, end: s.endDate, asleep: asleep.contains(s.value)))
        }
        let late = { (d: Date) -> Bool in
            let h = OrpitSleep.hourOfDay(d)
            return h >= 20 || h < 9
        }
        var nights: [OrpitSleep.Night] = []
        for list in bySource.values {
            var groups: [[Stretch]] = []
            var last = Date.distantPast
            for x in list.sorted(by: { $0.start < $1.start }) {
                let gap = x.start.timeIntervalSince(last)
                let broken = gap <= 4 * 3600 && late(last) && late(x.start)
                if groups.isEmpty || (gap > 2 * 3600 && !broken) { groups.append([]) }
                groups[groups.count - 1].append(x)
                last = max(last, x.end)
            }
            for g in groups {
                let hours = g.filter(\.asleep).reduce(0) { $0 + $1.end.timeIntervalSince($1.start) } / 3600
                guard let bed = g.first?.start, let wake = g.map(\.end).max(), hours >= 2, !OrpitSleep.isNap(hours: hours, bed: bed) else { continue }
                nights.append(.init(hours: (hours * 100).rounded() / 100, bed: bed, wake: wake))
            }
        }
        let today = OrpitDay.key(now)
        return nights.filter { OrpitDay.key($0.wake) == today }.max { $0.hours < $1.hours }
    }

    // MARK: - The message

    /// Only with the app closed: open, the app says it itself. A watch can
    /// write a night in pieces, so the message waits for it to settle, and
    /// one that grows meanwhile replaces it.
    private func say(_ night: OrpitSleep.Night, then done: @escaping () -> Void) {
        guard UIApplication.shared.applicationState == .background, let data = OrpitStore.readData(), data.sleep?.morning == true else { return done() }
        let day = OrpitDay.key(night.wake)
        let said = UserDefaults.standard
        let now = Date()
        if said.string(forKey: Self.daySaid) == day, said.double(forKey: Self.timeSaid) <= now.timeIntervalSince1970 { return done() }
        let at = max(now.addingTimeInterval(60), night.wake.addingTimeInterval(20 * 60))
        // In the evening it's no longer news.
        guard OrpitDay.key(at) == day, at.timeIntervalSince(night.wake) < 8 * 3600 else { return done() }

        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return done() }
            let content = UNMutableNotificationContent()
            content.title = data.word("goodMorning")
            content.body = Self.line(night, data)
            content.sound = .default
            // As the notifications plugin keeps it, so a tap opens the Sleep page.
            content.userInfo = ["cap_extra": ["screen": "sleep"]]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: at.timeIntervalSince(now), repeats: false)
            center.getPendingNotificationRequests { waiting in
                // Measured, so there's no need to ask whether it was the usual.
                let asked = waiting.filter { r in
                    Self.asks.contains(r.identifier) && ((r.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() ?? (r.trigger as? UNTimeIntervalNotificationTrigger)?.nextTriggerDate()).map { OrpitDay.key($0) == day } ?? false
                }
                center.removePendingNotificationRequests(withIdentifiers: asked.map(\.identifier))
                center.add(UNNotificationRequest(identifier: Self.message, content: content, trigger: trigger)) { error in
                    if error == nil {
                        said.set(day, forKey: Self.daySaid)
                        said.set(at.timeIntervalSince1970, forKey: Self.timeSaid)
                    }
                    done()
                }
            }
        }
    }

    /// "7h 12m, 20 min more than usual" (web/src/lib/nights.ts, nightLine).
    static func line(_ night: OrpitSleep.Night, _ data: WidgetData) -> String {
        let time = data.hm(night.hours)
        let say = { (key: String, more: String?) in
            data.word(key).replacingOccurrences(of: "{time}", with: time).replacingOccurrences(of: "{more}", with: more ?? "").replacingOccurrences(of: "{less}", with: more ?? "")
        }
        guard let usual = data.sleep?.usual else { return say("nightAsleep", nil) }
        let diff = Int(((night.hours - usual) * 60).rounded())
        if abs(diff) < 5 { return say("nightSame", nil) }
        let by = abs(diff)
        let much = by < 60 ? data.word("min").replacingOccurrences(of: "{n}", with: data.num(by))
            : by % 60 == 0 ? data.word("h").replacingOccurrences(of: "{h}", with: data.num(by / 60))
            : data.hm(Double(by) / 60)
        return say(diff > 0 ? "nightMore" : "nightLess", much)
    }
}
