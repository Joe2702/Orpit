import Foundation

// What the phone and the watch say to each other (App/WatchLink.swift,
// OrpitWatch/WatchLink.swift).
//
// The phone tells the watch how things are. The watch tells the phone what was
// done, each act with an id, over and over until the phone's news says it has
// it. So nothing is lost when the two are apart, and nothing is done twice.
//
// This file is compiled into the app and the watch app (and the widget
// extension, which doesn't use it).

/// How things are, for the watch.
struct WatchNews: Codable {
    struct Tick: Codable {
        let habitId: String
        let day: String
        let done: Bool
    }

    /// When it was put together, in milliseconds: an older one changes nothing.
    let at: Double
    /// The widgets' JSON, as the page wrote it; nil when signed out.
    let data: Data?
    /// Habits ticked since, that the page hasn't put in it yet.
    let ticks: [Tick]
    let live: LiveWorkout?
    /// The watch's acts the phone has, by id.
    let seen: [String]
}

/// Something done on the watch.
struct WatchAct: Codable, Identifiable {
    enum Kind: String, Codable { case habit, set, rest }

    var id = UUID().uuidString
    /// Milliseconds.
    var at = (Date().timeIntervalSince1970 * 1000).rounded()
    let kind: Kind
    /// The habit's id, or the set's; empty for a rest.
    var on = ""
    /// A habit's day.
    var day = ""
    /// The state a habit ends in.
    var done = false
    /// Seconds more rest; 0 ends it.
    var add = 0.0
}

enum WatchTalk {
    static func pack(_ news: WatchNews) -> [String: Any] { ["news": (try? JSONEncoder().encode(news)) ?? Data()] }
    static func pack(_ acts: [WatchAct]) -> [String: Any] { ["acts": (try? JSONEncoder().encode(acts)) ?? Data()] }
    static func news(_ said: [String: Any]) -> WatchNews? {
        (said["news"] as? Data).flatMap { try? JSONDecoder().decode(WatchNews.self, from: $0) }
    }
    static func acts(_ said: [String: Any]) -> [WatchAct] {
        (said["acts"] as? Data).flatMap { try? JSONDecoder().decode([WatchAct].self, from: $0) } ?? []
    }
}
