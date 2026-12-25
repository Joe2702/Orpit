import SwiftUI
import WidgetKit

/// Sleep: last night in the morning, and in the evening when to be in bed and
/// a "Good night" button; while they're asleep, "I'm awake". The buttons work
/// without opening Orpit. On the medium size, the week against the goal.
struct SleepWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrpitSleep", provider: SleepProvider()) { entry in
            SleepWidgetView(entry: entry)
                .orpitDirection(entry.base.data)
                .containerBackground(Palette.background, for: .widget)
                .widgetURL(URL(string: "orbit://open/sleep"))
        }
        .configurationDisplayName("Sleep")
        .description("Last night, tonight’s bedtime, and one tap for good night.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct SleepEntry: TimelineEntry {
    var date: Date { base.date }
    let base: OrpitEntry
    /// Since when they've been asleep, if they said good night.
    let since: Date?
    let last: OrpitSleep.Shown?
    /// From three hours before bed until five after: the night ahead, not the one behind.
    let evening: Bool

    static func at(_ date: Date) -> SleepEntry {
        let base = OrpitEntry.at(date)
        let queue = OrpitStore.queued()
        return SleepEntry(
            base: base,
            since: OrpitSleep.since(data: base.data, queue: queue, now: date),
            last: base.data.flatMap { OrpitSleep.lastNight($0, queue: queue, on: date) },
            evening: base.data?.sleep?.bedH.map { ((OrpitSleep.hourOfDay(date) - $0 + 27).truncatingRemainder(dividingBy: 24)) < 8 } ?? false
        )
    }
}

struct SleepProvider: TimelineProvider {
    func placeholder(in context: Context) -> SleepEntry { SleepEntry(base: .sample, since: nil, last: nil, evening: false) }

    func getSnapshot(in context: Context, completion: @escaping (SleepEntry) -> Void) { completion(.at(Date())) }

    /// Now, when the evening starts and ends, and at midnight, when last night stops being last night.
    func getTimeline(in context: Context, completion: @escaping (Timeline<SleepEntry>) -> Void) {
        let now = Date()
        let midnight = OrpitDay.nextDay(after: now)
        var times = [now, midnight]
        if let bed = OrpitStore.readData()?.sleep?.bedH {
            for h in [bed - 3, bed + 5] {
                let minute = Int((h * 60).rounded())
                let m = ((minute % 1440) + 1440) % 1440
                if let next = Calendar.current.nextDate(after: now, matching: DateComponents(hour: m / 60, minute: m % 60), matchingPolicy: .nextTime) { times.append(next) }
            }
        }
        let entries = times.sorted().filter { $0 < now.addingTimeInterval(86_400) }.map(SleepEntry.at)
        completion(Timeline(entries: entries, policy: .after(entries.last?.date.addingTimeInterval(60) ?? midnight)))
    }
}

struct SleepWidgetView: View {
    let entry: SleepEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if entry.base.hidden.contains("sleep") {
            switch family {
            case .systemSmall, .systemMedium: FocusHidden()
            case .accessoryCircular: Image(systemName: "eye.slash.fill")
            default: Label("Hidden by Focus", systemImage: "eye.slash.fill").font(.caption)
            }
        } else {
            switch family {
            case .accessoryCircular: circular
            case .accessoryInline: Label { Text(verbatim: inlineWords) } icon: { Image(systemName: "moon.fill") }
            case .accessoryRectangular: rectangular
            default:
                if let d = entry.base.data { home(d) } else { OpenOrpit() }
            }
        }
    }

    // MARK: Home Screen

    @ViewBuilder private func home(_ d: WidgetData) -> some View {
        if family == .systemSmall {
            now(d)
        } else {
            HStack(alignment: .top, spacing: 16) {
                now(d).frame(maxWidth: .infinity, alignment: .leading)
                if let s = d.sleep { SleepWeek(sleep: s).frame(maxWidth: .infinity) }
            }
        }
    }

    @ViewBuilder private func now(_ d: WidgetData) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top) {
                Text(d.word("sleep")).font(.footnote.weight(.semibold)).foregroundStyle(Palette.sleepText)
                Spacer(minLength: 0)
                if entry.since == nil, !entry.evening, let score = entry.last?.score {
                    ZStack {
                        Ring(value: Double(score) / 100, color: Palette.sleep, width: 4)
                        Text(d.num(score)).font(.caption2.weight(.bold)).monospacedDigit().foregroundStyle(Palette.text)
                    }
                    .frame(width: 32, height: 32)
                }
            }
            if let since = entry.since {
                Text(d.word("sleeping")).font(.caption).foregroundStyle(Palette.text2)
                big(d.clock(since))
                Spacer(minLength: 0)
                SleepButton(title: d.word("awake"), icon: "sun.max.fill", awake: true)
            } else if entry.evening {
                Text(d.sleep?.bed ?? "").font(.headline).foregroundStyle(Palette.text).lineLimit(3).minimumScaleFactor(0.7)
                Spacer(minLength: 0)
                SleepButton(title: d.word("goodNight"), icon: "moon.fill", awake: false)
            } else if let last = entry.last {
                big(last.time)
                Text(d.word("lastNight")).font(.caption).foregroundStyle(Palette.text2)
                Spacer(minLength: 0)
                if let times = last.times { Text(times).font(.caption).monospacedDigit().foregroundStyle(Palette.text2).lineLimit(1).minimumScaleFactor(0.6) }
            } else {
                Text(d.word("noSleep")).font(.headline).foregroundStyle(Palette.text).lineLimit(2).minimumScaleFactor(0.8)
                Spacer(minLength: 0)
                if let url = URL(string: OrpitLinks.sleep) {
                    // A small widget is one link, so there it's a label.
                    if family == .systemSmall { SleepLabel(title: d.word("logSleep"), icon: "plus") } else { Link(destination: url) { SleepLabel(title: d.word("logSleep"), icon: "plus") } }
                }
            }
        }
    }

    private func big(_ text: String) -> some View {
        Text(text).font(.title2.weight(.bold)).monospacedDigit().foregroundStyle(Palette.text).lineLimit(1).minimumScaleFactor(0.6)
    }

    // MARK: Lock Screen. The system tints these, so they carry no colours of their own.

    private var inlineWords: String {
        guard let d = entry.base.data else { return String(localized: "Sleep") }
        if let since = entry.since { return "\(d.word("sleeping")) \(d.clock(since))" }
        if entry.evening, let bed = d.sleep?.bed { return bed }
        return entry.last.map { "\($0.time) \(d.word("lastNight"))" } ?? d.word("noSleep")
    }

    @ViewBuilder private var circular: some View {
        if let last = entry.last, entry.since == nil, !entry.evening, let score = last.score {
            Gauge(value: Double(score), in: 0...100) {
                Image(systemName: "moon.fill")
            } currentValueLabel: {
                Text(verbatim: entry.base.data?.num(score) ?? String(score)).monospacedDigit()
            }
            .gaugeStyle(.accessoryCircularCapacity)
        } else {
            Button(intent: SleepButtonIntent(awake: entry.since != nil)) {
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: entry.since == nil ? "moon.fill" : "sun.max.fill").font(.title2).widgetAccentable()
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(entry.base.data?.word(entry.since == nil ? "goodNight" : "awake") ?? "")
        }
    }

    @ViewBuilder private var rectangular: some View {
        if let d = entry.base.data {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(d.word("sleep")).font(.headline).widgetAccentable()
                    Text(inlineWords).font(.body).lineLimit(2).minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if entry.since != nil || entry.evening {
                    Button(intent: SleepButtonIntent(awake: entry.since != nil)) {
                        Image(systemName: entry.since == nil ? "moon.fill" : "sun.max.fill").font(.title3).frame(width: 36, height: 36).background(.quaternary, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(d.word(entry.since == nil ? "goodNight" : "awake"))
                }
            }
        } else {
            Text("Open Orpit to set this up").font(.caption)
        }
    }
}

private struct SleepLabel: View {
    let title: String
    let icon: String

    var body: some View {
        Label(title, systemImage: icon)
            .font(.footnote.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(Palette.onSleep)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(Palette.sleep, in: Capsule())
    }
}

private struct SleepButton: View {
    let title: String
    let icon: String
    let awake: Bool

    var body: some View {
        Button(intent: SleepButtonIntent(awake: awake)) { SleepLabel(title: title, icon: icon) }.buttonStyle(.plain)
    }
}

/// The last seven mornings, full colour on the nights that reached the goal.
private struct SleepWeek: View {
    let sleep: WidgetData.Sleep

    var body: some View {
        let top = max(sleep.goal ?? 8, sleep.series.max() ?? 0, 1)
        VStack(alignment: .leading, spacing: 8) {
            GeometryReader { box in
                ZStack(alignment: .bottom) {
                    HStack(alignment: .bottom, spacing: 6) {
                        ForEach(Array(sleep.series.enumerated()), id: \.offset) { _, h in
                            Capsule()
                                .fill(h <= 0 ? Palette.track : h >= (sleep.goal ?? 8) - 0.01 ? Palette.sleep : Palette.sleep.opacity(0.45))
                                .frame(height: max(4, box.size.height * h / top))
                                .frame(maxWidth: .infinity)
                        }
                    }
                    Rectangle().fill(Palette.text3.opacity(0.5)).frame(height: 1).offset(y: -box.size.height * (sleep.goal ?? 8) / top)
                }
            }
            HStack(spacing: 6) {
                ForEach(Array(sleep.labels.enumerated()), id: \.offset) { _, l in
                    Text(l).font(.caption2).foregroundStyle(Palette.text3).frame(maxWidth: .infinity)
                }
            }
            Text(sleep.avg).font(.caption).foregroundStyle(Palette.text2).lineLimit(1).minimumScaleFactor(0.7)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(sleep.avg)
    }
}
