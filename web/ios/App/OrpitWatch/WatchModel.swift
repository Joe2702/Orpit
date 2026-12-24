import Foundation
import Observation

/// What the watch shows: the phone's last news, with whatever was done here
/// since on top. So a tick shows at once, and stays when the phone is out of
/// reach.
///
/// Both are kept in files: a watch app is closed all the time.
@Observable
final class WatchModel {
    static let shared = WatchModel()

    private(set) var news: WatchNews?
    private(set) var data: WidgetData?
    /// Done here, and not yet known to be on the phone. In order.
    private(set) var acts: [WatchAct] = []
    /// Tells the phone (WatchLink.swift).
    @ObservationIgnored var say: (() -> Void)?

    init(files: Bool = true) {
        folder = files ? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first : nil
        if let folder { try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }
        acts = load("acts.json") ?? []
        if let kept: WatchNews = load("news.json") { hear(kept) }
    }

    // MARK: - Shown

    var live: LiveWorkout? {
        guard let going = news?.live, going.v == 1 else { return nil }
        return acts.reduce(going) { w, act in
            switch act.kind {
            case .set: w.ticked(act.on, at: act.at) ?? w
            case .rest: w.rested(add: act.add, at: act.at) ?? w
            case .habit: w
            }
        }
    }

    func habits(on date: Date) -> [TodayHabit] {
        let told = (news?.ticks ?? []).map { ["kind": "habit", "habitId": $0.habitId, "day": $0.day, "done": $0.done] as [String: Any] }
        let here = acts.filter { $0.kind == .habit }.map { ["kind": "habit", "habitId": $0.on, "day": $0.day, "done": $0.done] as [String: Any] }
        return data?.habits(on: date, queue: told + here) ?? []
    }

    // MARK: - Done here

    func set(_ habit: TodayHabit, done: Bool, on date: Date) {
        act(WatchAct(kind: .habit, on: habit.id, day: OrpitDay.key(date), done: done))
    }
    func tick(_ step: LiveWorkout.Step) { act(WatchAct(kind: .set, on: step.id)) }
    func rest(add: Double) { act(WatchAct(kind: .rest, add: add)) }

    private func act(_ act: WatchAct) {
        // Away from the phone for weeks: the oldest go first.
        acts = Array((acts + [act]).suffix(300))
        save(acts, "acts.json")
        say?()
    }

    // MARK: - From the phone

    func hear(_ new: WatchNews) {
        // Answers and news travel separately, and can pass each other.
        guard new.at >= news?.at ?? 0 else { return }
        news = new
        data = new.data.flatMap(WidgetData.read)
        // Signed out: what's left here is of an account that's gone.
        let left = new.data == nil ? [] : acts.filter { !new.seen.contains($0.id) }
        if left.count != acts.count {
            acts = left
            save(acts, "acts.json")
        }
        save(new, "news.json")
    }

    // MARK: - Files

    @ObservationIgnored private let folder: URL?
    private func load<T: Decodable>(_ name: String) -> T? {
        folder.flatMap { try? Data(contentsOf: $0.appendingPathComponent(name)) }.flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }
    private func save<T: Encodable>(_ value: T, _ name: String) {
        guard let folder else { return }
        try? JSONEncoder().encode(value).write(to: folder.appendingPathComponent(name), options: .atomic)
    }
}
