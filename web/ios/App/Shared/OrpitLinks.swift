import AppIntents
import Foundation

// Ways into Orpit from outside it: the Control Center buttons, the choices on
// the app's icon, the phone's search and Siri. Each is one of the app's own
// orbit:// links (web/src/lib/shortcuts.ts), so they all land where a widget's
// tap would.
//
// This file is compiled into both the app and the widget extension.

enum OrpitLinks {
    /// The last link, until the page has taken it: it may not be up yet, or
    /// its session may still be on the way back. Only used in the app.
    @MainActor static private(set) var waiting: String?
    /// Set by the app's plugin: tells the page there's a link to take.
    @MainActor static var arrived: (() -> Void)?

    /// Follow one of Orpit's links. False if it isn't one.
    @MainActor @discardableResult
    static func follow(_ url: URL?) -> Bool {
        guard let url, url.scheme?.lowercased() == "orbit" else { return false }
        waiting = url.absoluteString
        arrived?()
        return true
    }

    @MainActor static func take() -> String? {
        defer { waiting = nil }
        return waiting
    }

    static let expense = "orbit://log/expense"
    static let sleep = "orbit://log/sleep"
    static let todo = "orbit://log/todo"
    static let workout = "orbit://start/workout"
    static let note = "orbit://log/note"
}

/// Opens Orpit at a link. Runs in the app, which iOS opens first.
struct OpenOrpitIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Orpit"
    static let openAppWhenRun = true
    static let isDiscoverable = false

    @Parameter(title: "Link")
    var link: String

    init() {}
    init(_ link: String) { self.link = link }

    @MainActor
    func perform() async throws -> some IntentResult {
        OrpitLinks.follow(URL(string: link))
        return .result()
    }
}
