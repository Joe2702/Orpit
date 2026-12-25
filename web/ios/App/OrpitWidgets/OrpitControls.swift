import AppIntents
import SwiftUI
import WidgetKit

// Buttons for Control Center, the Lock Screen's corners and the Action button.
// One tap and Orpit is open on the form itself.

@available(iOS 18.0, *)
struct ExpenseControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrpitExpenseControl") {
            ControlWidgetButton(action: OpenOrpitIntent(OrpitLinks.expense)) { Label("Log expense", systemImage: "creditcard.fill") }
        }
        .displayName("Log expense")
        .description("Opens Orpit ready to type what you spent.")
    }
}

@available(iOS 18.0, *)
struct WorkoutControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrpitWorkoutControl") {
            ControlWidgetButton(action: OpenOrpitIntent(OrpitLinks.workout)) { Label("Start workout", systemImage: "dumbbell.fill") }
        }
        .displayName("Start workout")
        .description("Starts the workout planned for today, or opens your routines.")
    }
}

@available(iOS 18.0, *)
struct SleepControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrpitSleepControl") {
            ControlWidgetButton(action: OpenOrpitIntent(OrpitLinks.sleep)) { Label("Log sleep", systemImage: "moon.fill") }
        }
        .displayName("Log sleep")
        .description("Opens Orpit ready to log last night.")
    }
}

@available(iOS 18.0, *)
struct TodoControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrpitTodoControl") {
            ControlWidgetButton(action: OpenOrpitIntent(OrpitLinks.todo)) { Label("Add to-do", systemImage: "checklist") }
        }
        .displayName("Add to-do")
        .description("Opens Orpit ready to type a task.")
    }
}

/// On at bedtime, off when they're up: the night logs itself.
@available(iOS 18.0, *)
struct GoodNightControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "OrpitGoodNightControl", provider: Provider()) { asleep in
            ControlWidgetToggle("Good night", isOn: asleep, action: SleepingIntent()) { on in
                Label(on ? "Asleep" : "Good night", systemImage: on ? "sun.max.fill" : "moon.fill")
            }
            .tint(Palette.sleep)
        }
        .displayName("Good night")
        .description("Turn it on when you go to bed and off when you’re up.")
    }

    struct Provider: ControlValueProvider {
        let previewValue = false
        func currentValue() async throws -> Bool { OrpitSleep.since() != nil }
    }
}
