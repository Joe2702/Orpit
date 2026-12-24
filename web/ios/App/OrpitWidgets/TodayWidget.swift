import AppIntents
import SwiftUI
import WidgetKit

/// Today: the habits due today, each one a button that ticks it off (iOS 17
/// interactive widgets). The tick shows at once; the app records it when it
/// next opens (ToggleHabitIntent, OrpitStore).
struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrpitToday", provider: OrpitProvider()) { entry in
            TodayView(entry: entry)
                .orpitDirection(entry.data)
                .containerBackground(Palette.background, for: .widget)
                .widgetURL(URL(string: "orbit://open/habits"))
        }
        .configurationDisplayName("Today")
        .description("Today’s habits. Tap one to tick it off.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct TodayView: View {
    let entry: OrpitEntry
    @Environment(\.widgetFamily) private var family

    /// How many rows fit. Still to do first when they don't all fit; then the
    /// habits' own order, so a row doesn't jump as it's tapped. When they
    /// don't all fit, one row less, to leave room for the "+N" line.
    private var rows: [TodayHabit] {
        let fits = family == .systemSmall ? 3 : 4
        let all = entry.habits
        guard all.count > fits else { return all }
        let chosen = Set((all.filter { !$0.done } + all.filter(\.done)).prefix(fits - 1).map(\.id))
        return all.filter { chosen.contains($0.id) }
    }

    var body: some View {
        if entry.hidden.contains("habits") {
            FocusHidden()
        } else if entry.data == nil && entry.habits.isEmpty {
            OpenOrpit()
        } else if family == .systemSmall {
            VStack(alignment: .leading, spacing: 8) {
                header
                list
                Spacer(minLength: 0)
            }
        } else {
            HStack(spacing: 16) {
                summary.frame(width: 112)
                VStack(alignment: .leading, spacing: 8) {
                    list
                    Spacer(minLength: 0)
                }
            }
        }
    }

    private var title: String {
        let t = entry.data?.word("habits") ?? ""
        return t.isEmpty ? String(localized: "Habits") : t
    }

    private var count: String {
        let d = entry.data
        let n = { (x: Int) in d?.num(x) ?? String(x) }
        return entry.habits.isEmpty ? "—" : "\(n(entry.done))/\(n(entry.habits.count))"
    }

    private var allDone: Bool { !entry.habits.isEmpty && entry.done == entry.habits.count }

    private var header: some View {
        HStack(spacing: 4) {
            Text(title).font(.footnote.weight(.semibold)).foregroundStyle(allDone ? Palette.good : Palette.accent)
            Spacer(minLength: 4)
            Text(count).font(.footnote.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.text2)
        }
    }

    /// The ring and the day's line, beside the list on the medium size.
    private var summary: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.footnote.weight(.semibold)).foregroundStyle(allDone ? Palette.good : Palette.accent)
            ZStack {
                Ring(value: entry.habits.isEmpty ? 0 : Double(entry.done) / Double(entry.habits.count), color: allDone ? Palette.good : Palette.accent)
                Text(count).font(.headline).monospacedDigit().foregroundStyle(Palette.text)
                    .minimumScaleFactor(0.6).lineLimit(1).padding(.horizontal, 12)
            }
            .frame(width: 72, height: 72)
            Text(habitsLine(entry)).font(.caption).foregroundStyle(allDone ? Palette.good : Palette.text2).lineLimit(2)
        }
    }

    @ViewBuilder
    private var list: some View {
        if entry.habits.isEmpty {
            Text(entry.data?.word("noneDue") ?? "").font(.subheadline).foregroundStyle(Palette.text2)
        } else {
            ForEach(rows) { h in
                Button(intent: ToggleHabitIntent(habitID: h.id, day: entry.day)) {
                    HStack(spacing: 8) {
                        Image(systemName: h.done ? "checkmark.circle.fill" : "circle")
                            .font(.title3)
                            .foregroundStyle(h.done ? Palette.good : Palette.text3)
                        Text(h.name)
                            .font(.subheadline)
                            .foregroundStyle(h.done ? Palette.text3 : Palette.text)
                            .lineLimit(1)
                            // Hidden while the phone is locked (StandBy), as App lock would.
                            .privacySensitive()
                        Spacer(minLength: 0)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(h.name)
                .accessibilityValue(h.done ? Text(entry.data?.word("done") ?? "") : Text(""))
            }
            let more = entry.habits.count - rows.count
            if more > 0 {
                Text(verbatim: "+\(entry.data?.num(more) ?? String(more))").font(.caption).foregroundStyle(Palette.text3)
            }
        }
    }
}
