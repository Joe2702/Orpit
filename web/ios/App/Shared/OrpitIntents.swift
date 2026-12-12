import AppIntents
import Foundation
import WidgetKit

// What Siri, Shortcuts and the widgets can do without opening Orpit.
//
// None of these reach the server: an intent can run while the app is closed
// and the phone is offline. Each one adds an action to the App Group queue
// (OrpitStore), and the app applies the queue on its next launch or return to
// the front, through the same code as a tap in the app, so a guest's entries
// land on the phone and an account's go to the server.
//
// This file is compiled into both the app and the widget extension (the
// widget's check-off buttons run there): the things to pick and the widget's
// own intent. The Siri and Shortcuts intents are in the app only
// (App/SiriIntents.swift), so Shortcuts lists each of them once; the phrases
// Siri listens for are in App/AppShortcuts.swift.

// MARK: - Things to pick

struct HabitEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Habit")
    static let defaultQuery = HabitQuery()

    let id: String
    let name: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

/// The habits the app last wrote, so Siri knows them by name.
struct HabitQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [HabitEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [HabitEntity] {
        let all = all()
        // Exact first, so "Read" doesn't pick "Read 20 pages" when both exist.
        let exact = all.filter { $0.name.compare(string, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame }
        return exact.isEmpty ? all.filter { $0.name.localizedStandardContains(string) } : exact
    }

    func suggestedEntities() async throws -> [HabitEntity] { all() }

    private func all() -> [HabitEntity] {
        OrpitStore.readData()?.habits.list.compactMap { h in h.id.map { HabitEntity(id: $0, name: h.name) } } ?? []
    }
}

struct CategoryEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Category")
    static let defaultQuery = CategoryQuery()

    /// The category's name as the app files it ("Food"); `label` is how it reads ("طعام").
    let id: String
    let label: String

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(label)") }
}

struct CategoryQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [CategoryEntity] {
        all().filter { identifiers.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [CategoryEntity] {
        all().filter { $0.label.localizedStandardContains(string) || $0.id.localizedStandardContains(string) }
    }

    func suggestedEntities() async throws -> [CategoryEntity] { all() }

    private func all() -> [CategoryEntity] {
        OrpitStore.readData()?.cats?.map { CategoryEntity(id: $0.name, label: $0.label) } ?? []
    }
}

struct OrpitIntentError: Error, CustomLocalizedStringResourceConvertible {
    let localizedStringResource: LocalizedStringResource

    /// The App Group couldn't be written (see OrpitStore.append).
    static let notSaved = OrpitIntentError(localizedStringResource: "Orpit couldn’t save that. Open Orpit and try again.")
}

// MARK: - The widget's check-off button

/// Tick or untick a habit from the Today widget. Not offered in Shortcuts:
/// Check off habit is the one people pick there.
struct ToggleHabitIntent: AppIntent {
    static let title: LocalizedStringResource = "Check off habit"
    static let isDiscoverable = false

    @Parameter(title: "Habit")
    var habitID: String

    /// The day the widget was showing, so a tap just after midnight on
    /// yesterday's list ticks yesterday.
    @Parameter(title: "Day")
    var day: String

    init() {}

    init(habitID: String, day: String) {
        self.habitID = habitID
        self.day = day
    }

    func perform() async throws -> some IntentResult {
        OrpitStore.setHabit(habitID, day: day, done: !OrpitStore.isDone(habitID, day: day))
        // A widget button reloads its own widget; the others follow.
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
