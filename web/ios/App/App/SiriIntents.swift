import AppIntents
import Foundation
import WidgetKit

// Log expense, Check off habit and Add to-do, for Siri and Shortcuts. In the
// app only, not the widget extension, so each is listed once. They queue into
// the App Group like the widget does (Shared/OrpitIntents.swift explains why).

// MARK: - Siri and Shortcuts

struct CheckOffHabitIntent: AppIntent {
    static let title: LocalizedStringResource = "Check off habit"
    static let description = IntentDescription("Ticks off one of your habits for today.")

    @Parameter(title: "Habit", requestValueDialog: IntentDialog("Which habit?"))
    var habit: HabitEntity

    static var parameterSummary: some ParameterSummary {
        Summary("Check off \(\.$habit)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let today = OrpitDay.key()
        if OrpitStore.isDone(habit.id, day: today) {
            return .result(dialog: "\(habit.name) is already done today.")
        }
        guard OrpitStore.setHabit(habit.id, day: today, done: true) else { throw OrpitIntentError.notSaved }
        WidgetCenter.shared.reloadAllTimelines()
        return .result(dialog: "Checked off \(habit.name).")
    }
}

struct LogExpenseIntent: AppIntent {
    static let title: LocalizedStringResource = "Log expense"
    static let description = IntentDescription("Adds an expense to Money, in your home currency.")

    @Parameter(title: "Amount", requestValueDialog: IntentDialog("How much did you spend?"))
    var amount: Double

    @Parameter(title: "Category")
    var category: CategoryEntity?

    @Parameter(title: "Note")
    var note: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Log \(\.$amount) for \(\.$category)") {
            \.$note
        }
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard amount.isFinite, amount > 0 else {
            throw OrpitIntentError(localizedStringResource: "Say an amount above zero.")
        }
        // Cents at most, as the composer keeps them.
        let value = (amount * 100).rounded() / 100
        var fields: [String: Any] = ["amount": value]
        if let category { fields["cat"] = category.id }
        if let note = note?.trimmingCharacters(in: .whitespacesAndNewlines), !note.isEmpty { fields["note"] = String(note.prefix(200)) }
        guard OrpitStore.append(kind: "expense", fields) else { throw OrpitIntentError.notSaved }
        return .result(dialog: "Logged \(Self.format(value)). Orpit adds it when you next open the app.")
    }

    /// "E£ 120" in the app's own language and currency, or the bare number
    /// before the app has said what those are.
    private static func format(_ value: Double) -> String {
        let data = OrpitStore.readData()
        guard let code = data?.currency, !code.isEmpty else { return value.formatted(.number.precision(.fractionLength(0...2))) }
        let locale = data?.locale.map { Locale(identifier: $0) } ?? .current
        // "E£ 120", not "E£ 120.00": cents only when there are some.
        return value.formatted(.currency(code: code).precision(.fractionLength(0...2)).locale(locale))
    }
}

/// A bank text, passed on by the Shortcuts automation "When I get a message
/// from my bank → Add bank message". iOS lets no app read texts, so this is
/// how Orpit hears of a payment on an iPhone. It runs without opening the app
/// (an automation set to run immediately), queues the text in the App Group,
/// and the app reads it with the same reader as Android's inbox when it next
/// opens. The server drops a text it already has.
struct AddBankMessageIntent: AppIntent {
    static let title: LocalizedStringResource = "Add bank message"
    static let description = IntentDescription("Reads a payment from a bank text message and adds it to Money.")
    static let openAppWhenRun = false

    @Parameter(title: "Message")
    var message: String

    @Parameter(title: "Sender")
    var sender: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Add bank message \(\.$message)") {
            \.$sender
        }
    }

    func perform() async throws -> some IntentResult {
        let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { throw OrpitIntentError(localizedStringResource: "The message is empty.") }
        var fields: [String: Any] = ["text": String(text.prefix(2000))]
        if let from = sender?.trimmingCharacters(in: .whitespacesAndNewlines), !from.isEmpty { fields["sender"] = String(from.prefix(60)) }
        guard OrpitStore.append(kind: "sms", fields) else { throw OrpitIntentError.notSaved }
        return .result()
    }
}

struct AddTodoIntent: AppIntent {
    static let title: LocalizedStringResource = "Add to-do"
    static let description = IntentDescription("Adds a task to your first to-do list.")

    @Parameter(title: "Task", requestValueDialog: IntentDialog("What’s the task?"))
    var title: String

    static var parameterSummary: some ParameterSummary {
        Summary("Add \(\.$title) to To-do")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let text = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else {
            throw OrpitIntentError(localizedStringResource: "Say what the task is.")
        }
        guard OrpitStore.append(kind: "todo", ["title": String(text.prefix(200))]) else { throw OrpitIntentError.notSaved }
        return .result(dialog: "Added “\(text)” to To-do.")
    }
}
