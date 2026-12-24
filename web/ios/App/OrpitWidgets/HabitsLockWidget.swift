import SwiftUI
import WidgetKit

/// The Lock Screen: today's habits as a ring, a line, or a line beside the
/// clock. The system tints these, so they carry no colours of their own.
struct HabitsLockWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrpitHabitsLock", provider: OrpitProvider()) { entry in
            HabitsLockView(entry: entry)
                .orpitDirection(entry.data)
                .containerBackground(for: .widget) { AccessoryWidgetBackground() }
                .widgetURL(URL(string: "orbit://open/habits"))
        }
        .configurationDisplayName("Habits")
        .description("How many of today’s habits are done.")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct HabitsLockView: View {
    let entry: OrpitEntry
    @Environment(\.widgetFamily) private var family

    private var count: String {
        let n = { (x: Int) in entry.data?.num(x) ?? String(x) }
        return "\(n(entry.done))/\(n(entry.habits.count))"
    }

    private var title: String {
        let t = entry.data?.word("habits") ?? ""
        return t.isEmpty ? String(localized: "Habits") : t
    }

    var body: some View {
        if entry.hidden.contains("habits") {
            hiddenByFocus
        } else {
            shown
        }
    }

    @ViewBuilder private var hiddenByFocus: some View {
        switch family {
        case .accessoryCircular: Image(systemName: "moon.fill")
        default: Label("Hidden by Focus", systemImage: "moon.fill").font(.caption)
        }
    }

    @ViewBuilder private var shown: some View {
        switch family {
        case .accessoryCircular:
            Gauge(value: Double(entry.done), in: 0...Double(max(entry.habits.count, 1))) {
                Image(systemName: "checkmark")
            } currentValueLabel: {
                Text(verbatim: count).monospacedDigit()
            }
            .gaugeStyle(.accessoryCircularCapacity)
        case .accessoryInline:
            Label {
                Text(verbatim: entry.data == nil ? title : "\(title) \(count)")
            } icon: {
                Image(systemName: "checkmark.circle")
            }
        default:
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(.headline).widgetAccentable()
                if entry.data == nil {
                    Text("Open Orpit to set this up").font(.caption)
                } else {
                    Text(habitsLine(entry)).font(.body)
                    // The next one to do, so a glance says what's left.
                    if let next = entry.habits.first(where: { !$0.done }) {
                        Text(next.name).font(.body).foregroundStyle(.secondary).lineLimit(1)
                            // Hidden until Face ID, on the Lock Screen.
                            .privacySensitive()
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
