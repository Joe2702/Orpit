import SwiftUI
import WidgetKit

/// Money: what's safe to spend this month, worked out by the app exactly as
/// the Money tab shows it, and on the medium size what's been spent against
/// the budget and a button that opens the expense composer.
struct MoneyWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrpitMoney", provider: OrpitProvider()) { entry in
            MoneyView(entry: entry)
                .orpitDirection(entry.data)
                .containerBackground(Palette.background, for: .widget)
                .widgetURL(URL(string: "orbit://open/finances"))
        }
        .configurationDisplayName("Safe to spend")
        .description("What you can still spend this month, and one tap to log an expense.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct MoneyView: View {
    let entry: OrpitEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if entry.hidden.contains("finances") {
            FocusHidden()
        } else if let d = entry.data, let m = d.money {
            if family == .systemSmall {
                VStack(alignment: .leading, spacing: 4) {
                    headline(d, m)
                    Spacer(minLength: 0)
                }
            } else {
                HStack(alignment: .top, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        headline(d, m)
                        Spacer(minLength: 0)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .leading, spacing: 8) {
                        if m.left != nil, let spent = m.spent {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(spent).font(.headline).monospacedDigit().foregroundStyle(Palette.text).lineLimit(1).minimumScaleFactor(0.6).privacySensitive()
                                Text(d.word("spent")).font(.caption).foregroundStyle(Palette.text2)
                            }
                        }
                        if let pct = m.budgetPct, let text = m.budgetText {
                            // Over the budget, the bar says so in the warning colour.
                            ProgressView(value: Double(min(pct, 100)), total: 100)
                                .tint(pct > 100 ? Palette.warning : Palette.money)
                            Text(text).font(.caption).foregroundStyle(Palette.text2).lineLimit(1).privacySensitive()
                        }
                        Spacer(minLength: 0)
                        Link(destination: URL(string: "orbit://log/expense")!) {
                            Label(d.word("expense"), systemImage: "plus")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(Palette.onAccent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(Palette.accent, in: Capsule())
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        } else {
            OpenOrpit()
        }
    }

    /// Safe to spend, big. Without a basis for it (no income or budget yet),
    /// what's been spent this month instead, as the Android widget leads with.
    @ViewBuilder
    private func headline(_ d: WidgetData, _ m: WidgetData.Money) -> some View {
        // The figures are hidden while the phone is locked (StandBy), as App lock would.
        if let left = m.left {
            Text(d.word("safeToSpend")).font(.footnote.weight(.semibold)).foregroundStyle(Palette.money)
            Text(left)
                .font(.title2.weight(.bold)).monospacedDigit()
                .foregroundStyle((m.over ?? false) ? Palette.warning : Palette.text)
                .lineLimit(1).minimumScaleFactor(0.5)
                .privacySensitive()
            if let safe = m.safe {
                Text(safe).font(.caption).foregroundStyle(Palette.text2).lineLimit(2).privacySensitive()
            }
        } else {
            Text(d.word("money")).font(.footnote.weight(.semibold)).foregroundStyle(Palette.money)
            Text(m.spent ?? "—")
                .font(.title2.weight(.bold)).monospacedDigit().foregroundStyle(Palette.text)
                .lineLimit(1).minimumScaleFactor(0.5)
                .privacySensitive()
            Text(d.word("spent")).font(.caption).foregroundStyle(Palette.text2)
        }
    }
}
