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
        let locale = data?.locale.map(Locale.init(page:)) ?? .current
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

/// An Apple Pay payment, passed on by the Shortcuts automation "When I tap a
/// Wallet card → Add Apple Pay payment" (web/src/lib/applePay.ts). The amount
/// comes as the phone writes it ("EGP 120.00"); the app reads it. Queued like
/// the bank texts above.
struct AddApplePayIntent: AppIntent {
    static let title: LocalizedStringResource = "Add Apple Pay payment"
    static let description = IntentDescription("Adds a payment made with Apple Pay to Money.")
    static let openAppWhenRun = false

    @Parameter(title: "Amount")
    var amount: String?

    @Parameter(title: "Merchant")
    var merchant: String?

    @Parameter(title: "Card")
    var card: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Add Apple Pay payment \(\.$amount)") {
            \.$merchant
            \.$card
        }
    }

    func perform() async throws -> some IntentResult {
        // A pass tapped at a gate has no amount: nothing to add.
        guard let amount, amount.rangeOfCharacter(from: .decimalDigits) != nil else { return .result() }
        var fields: [String: Any] = ["amount": String(amount.prefix(60))]
        if let merchant { fields["merchant"] = String(merchant.prefix(120)) }
        if let card { fields["card"] = String(card.prefix(60)) }
        guard OrpitStore.append(kind: "pay", fields) else { throw OrpitIntentError.notSaved }
        return .result()
    }
}

/// "Good night": from now until "I'm awake" is the night. Shortcuts can run
/// both by themselves, when the phone's own Sleep Focus starts and ends.
struct GoodNightIntent: AppIntent {
    static let title: LocalizedStringResource = "Good night"
    static let description = IntentDescription("Starts your night. Say I’m awake when you get up, and Orpit logs it.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard OrpitSleep.goodNight() else { throw OrpitIntentError.notSaved }
        return .result(dialog: "Good night. Tell Orpit you’re awake when you get up.")
    }
}

struct AwakeIntent: AppIntent {
    static let title: LocalizedStringResource = "I’m awake"
    static let description = IntentDescription("Ends the night you started with Good night, and logs it.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let data = OrpitStore.readData()
        guard let since = OrpitSleep.since(data: data) else {
            return .result(dialog: "You didn’t say good night, so there’s no night to end. Open Orpit to log it.")
        }
        guard OrpitSleep.awake() else { throw OrpitIntentError.notSaved }
        let slept = Date().timeIntervalSince(since)
        guard slept >= OrpitSleep.shortest else { return .result(dialog: "That was too short to log.") }
        let time = data?.hm(slept / 3600) ?? Duration.seconds(slept).formatted(.units(allowed: [.hours, .minutes], width: .narrow))
        return .result(dialog: "Good morning. That was \(time) in bed.")
    }
}

struct StartWorkoutIntent: AppIntent {
    static let title: LocalizedStringResource = "Start workout"
    static let description = IntentDescription("Starts the workout planned for today, or opens your routines.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        OrpitLinks.follow(URL(string: OrpitLinks.workout))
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
