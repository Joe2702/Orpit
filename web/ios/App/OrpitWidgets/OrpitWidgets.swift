import SwiftUI
import WidgetKit

// Orpit's widgets: Today (habits you can tick off), Money (safe to spend),
// Sleep (last night and bedtime) and a Lock Screen one for habits. They show what the app wrote to the App Group
// (OrpitStore), the same JSON and words as the Android widgets
// (web/src/lib/widgetData.ts, Widgets.java), in the app's language and
// direction, light and dark.

@main
struct OrpitWidgetBundle: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        MoneyWidget()
        SleepWidget()
        HabitsLockWidget()
        WorkoutActivity()
        if #available(iOS 18.0, *) {
            ExpenseControl()
            WorkoutControl()
            SleepControl()
            GoodNightControl()
            TodoControl()
        }
    }
}

// MARK: - The timeline

struct OrpitEntry: TimelineEntry {
    let date: Date
    /// Null before Orpit has written anything.
    let data: WidgetData?
    /// Today's habits, as tapped so far.
    let habits: [TodayHabit]
    /// The sections a Focus is hiding.
    var hidden: Set<String> = []

    var day: String { OrpitDay.key(date) }
    var done: Int { habits.filter(\.done).count }

    static func at(_ date: Date) -> OrpitEntry {
        let data = OrpitStore.readData()
        return OrpitEntry(date: date, data: data, habits: data?.habits(on: date, queue: OrpitStore.queued()) ?? [], hidden: OrpitFocus.hidden())
    }

    /// The widget gallery's preview, before there's anything real to show.
    static var sample: OrpitEntry {
        let names: [LocalizedStringResource] = ["Walk", "Read 20 pages", "Drink water", "Stretch"]
        let habits = names.enumerated().map { i, n in TodayHabit(id: "\(i)", name: String(localized: n), done: i < 2) }
        return OrpitEntry(date: Date(), data: nil, habits: habits)
    }
}

struct OrpitProvider: TimelineProvider {
    func placeholder(in context: Context) -> OrpitEntry { .sample }

    func getSnapshot(in context: Context, completion: @escaping (OrpitEntry) -> Void) {
        let now = OrpitEntry.at(Date())
        completion(context.isPreview && now.data == nil ? .sample : now)
    }

    /// Now, and again at midnight, when a new day's habits are due and none
    /// of them is ticked yet. The app reloads it whenever its data changes.
    func getTimeline(in context: Context, completion: @escaping (Timeline<OrpitEntry>) -> Void) {
        let now = Date()
        let midnight = OrpitDay.nextDay(after: now)
        completion(Timeline(entries: [.at(now), .at(midnight)], policy: .after(midnight)))
    }
}

// MARK: - Colours: the app's palette (web/src/theme.css), as the Android widgets use it

extension Color {
    fileprivate init(light: UInt32, dark: UInt32) {
        func ui(_ hex: UInt32) -> UIColor {
            UIColor(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
        }
        self.init(uiColor: UIColor { $0.userInterfaceStyle == .dark ? ui(dark) : ui(light) })
    }
}

enum Palette {
    static let background = Color(light: 0xFFFFFF, dark: 0x161619)
    static let text = Color(light: 0x131317, dark: 0xF0F0F3)
    static let text2 = Color(light: 0x5C5C66, dark: 0xA2A2AC)
    static let text3 = Color(light: 0x6E6E78, dark: 0x868690)
    static let track = Color(light: 0xE6E6EC, dark: 0x2B2B32)
    static let accent = Color(light: 0x3D4ED8, dark: 0x7D97FB)
    static let onAccent = Color(light: 0xFFFFFF, dark: 0x0C0C0F)
    static let good = Color(light: 0x23926A, dark: 0x4DBB8F)
    static let money = Color(light: 0xC98420, dark: 0xE5A94E)
    static let workouts = Color(light: 0xD65F47, dark: 0xEA8A76)
    static let warning = Color(light: 0xD9654E, dark: 0xEA8A76)
    static let sleep = Color(light: 0x7C55D6, dark: 0xC58AF0)
    static let onSleep = Color(light: 0xFFFFFF, dark: 0x0C0C0F)
    /// Sleep's colour as small text, dark enough to read on the card.
    static let sleepText = Color(light: 0x6748B0, dark: 0xCE9EF0)
}

// MARK: - Shared pieces

extension View {
    /// The app's language decides the direction, not the phone's.
    func orpitDirection(_ data: WidgetData?) -> some View {
        environment(\.layoutDirection, (data?.rtl ?? false) ? .rightToLeft : .leftToRight)
    }
}

/// Shown before Orpit has written anything.
struct OpenOrpit: View {
    var body: some View {
        Text("Open Orpit to set this up")
            .font(.footnote)
            .foregroundStyle(Palette.text2)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

/// Shown instead of a section the Focus that's on hides.
struct FocusHidden: View {
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "moon.fill").font(.title3)
            Text("Hidden by Focus").font(.footnote)
        }
        .foregroundStyle(Palette.text2)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// "3 of 6 done", "All done for today" or "Nothing due today", in the app's words.
func habitsLine(_ entry: OrpitEntry) -> String {
    guard let d = entry.data else { return "" }
    let due = entry.habits.count
    if due == 0 { return d.word("noneDue") }
    if entry.done == due { return d.word("allDone") }
    return d.word("doneOf").replacingOccurrences(of: "{done}", with: d.num(entry.done)).replacingOccurrences(of: "{due}", with: d.num(due))
}

/// The ring Orpit uses for a day's habits.
struct Ring: View {
    let value: Double
    let color: Color
    var width: CGFloat = 8

    var body: some View {
        ZStack {
            Circle().stroke(Palette.track, lineWidth: width)
            Circle()
                .trim(from: 0, to: max(0, min(1, value)))
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
    }
}
