import AppIntents

// The phrases Siri and Spotlight offer for Orpit's intents (OrpitIntents.swift),
// ready without the person setting anything up. The Arabic is in
// ar.lproj/AppShortcuts.strings. Every phrase has to name the app.
struct OrpitShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: LogExpenseIntent(),
            phrases: [
                "Log an expense in \(.applicationName)",
                "Add an expense in \(.applicationName)",
            ],
            shortTitle: "Log expense",
            systemImageName: "creditcard"
        )
        AppShortcut(
            intent: CheckOffHabitIntent(),
            phrases: [
                "Check off \(\.$habit) in \(.applicationName)",
                "Check off a habit in \(.applicationName)",
            ],
            shortTitle: "Check off habit",
            systemImageName: "checkmark.circle"
        )
        AppShortcut(
            intent: AddTodoIntent(),
            phrases: [
                "Add a task in \(.applicationName)",
                "Add to my to-do list in \(.applicationName)",
            ],
            shortTitle: "Add to-do",
            systemImageName: "checklist"
        )
        AppShortcut(
            intent: StartWorkoutIntent(),
            phrases: [
                "Start a workout in \(.applicationName)",
                "Start my workout in \(.applicationName)",
            ],
            shortTitle: "Start workout",
            systemImageName: "dumbbell"
        )
    }

    static let shortcutTileColor: ShortcutTileColor = .navy
}
