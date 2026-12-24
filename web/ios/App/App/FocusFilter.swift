import AppIntents
import WidgetKit

/// Settings → Focus → a Focus → Add Filter → Orpit: what Orpit leaves out while
/// that Focus is on, in the app and in its widgets. Nothing is deleted, and
/// everything is back when the Focus ends: iOS then runs this once more with
/// every switch at its default, which is why they all start off.
struct OrpitFocusFilter: SetFocusFilterIntent {
    static let title: LocalizedStringResource = "Hide sections"
    static let description: IntentDescription? = IntentDescription("Hides the parts of Orpit you choose while this Focus is on.")

    @Parameter(title: "Hide Money", default: false)
    var money: Bool
    @Parameter(title: "Hide Habits", default: false)
    var habits: Bool
    @Parameter(title: "Hide Workouts", default: false)
    var workouts: Bool
    @Parameter(title: "Hide Sleep", default: false)
    var sleep: Bool
    @Parameter(title: "Hide To-do lists", default: false)
    var todos: Bool
    @Parameter(title: "Hide Counters", default: false)
    var counters: Bool

    var displayRepresentation: DisplayRepresentation {
        let names: [(Bool, LocalizedStringResource)] = [
            (money, "Money"), (habits, "Habits"), (workouts, "Workouts"), (sleep, "Sleep"), (todos, "To-do lists"), (counters, "Counters"),
        ]
        let hidden = names.filter(\.0).map { String(localized: $0.1) }
        guard !hidden.isEmpty else { return DisplayRepresentation(title: "Hide sections", subtitle: "Nothing chosen yet") }
        return DisplayRepresentation(title: "Hide sections", subtitle: "\(hidden.formatted(.list(type: .and)))")
    }

    /// The app's own names for them (web/src/lib/modules.ts).
    var sections: Set<String> {
        let all = [(money, "finances"), (habits, "habits"), (workouts, "workouts"), (sleep, "sleep"), (todos, "todos"), (counters, "counters")]
        return Set(all.filter(\.0).map(\.1))
    }

    func perform() async throws -> some IntentResult {
        await Self.apply(sections)
        return .result()
    }

    /// What's on, asked for as the app comes up, in case a change was missed.
    /// It throws when no Focus with this filter is on.
    static func refresh() {
        Task { await apply((try? await OrpitFocusFilter.current)?.sections ?? []) }
    }

    /// Told to the page, when it's open.
    @MainActor static var changed: (() -> Void)?

    @MainActor static func apply(_ sections: Set<String>) {
        guard OrpitFocus.hide(sections) else { return }
        WidgetCenter.shared.reloadAllTimelines()
        changed?()
    }
}
