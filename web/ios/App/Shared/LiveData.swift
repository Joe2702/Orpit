import Foundation

// The workout going on, outside the page: the Lock Screen, the Dynamic Island
// and the Apple Watch.
//
// The page (web/src/lib/liveWorkout.ts) hands over every set still to do,
// worded and in order, and each of those places moves along that list by
// itself. So a set can be ticked with the phone locked and the page asleep,
// and none of them needs to know what an exercise is.
//
// This file is compiled into the app, the widget extension and the watch app.

struct LiveWorkout: Codable {
    struct Step: Codable, Hashable {
        let id: String
        let ex: String
        /// "Set 2 of 4".
        let line: String
        /// "60 kg × 8"; empty when nothing says what to aim for.
        let aim: String
        let rest: Int
        let ready: Bool
    }
    struct Rest: Codable, Hashable {
        /// Milliseconds, as the page counts.
        var until: Double
        var total: Double
    }

    let v: Int
    let name: String
    let startedAt: Double
    var done: Int
    let total: Int
    var steps: [Step]
    var rest: Rest?
    let locale: String
    let digits: String
    let rtl: Bool
    let t: [String: String]

    func word(_ key: String) -> String { t[key] ?? "" }

    /// "5 of 12 sets".
    var count: String { word("count").replacingOccurrences(of: "{done}", with: OrpitDigits.shape(String(done), digits)) }

    /// With `set` ticked at `at`; nil unless that's the one to do now, and it
    /// can be ticked as it is.
    func ticked(_ set: String, at: Double) -> LiveWorkout? {
        guard let step = steps.first, step.id == set, step.ready else { return nil }
        var w = self
        w.steps.removeFirst()
        w.done += 1
        w.rest = step.rest > 0 ? Rest(until: at + Double(step.rest) * 1000, total: Double(step.rest)) : nil
        return w
    }

    /// With `add` seconds more rest, or with 0, no more of it; nil without one.
    func rested(add: Double, at: Double) -> LiveWorkout? {
        guard let r = rest else { return nil }
        var w = self
        w.rest = add > 0 && r.until > at ? Rest(until: r.until + add * 1000, total: r.total + add) : nil
        return w
    }
}
