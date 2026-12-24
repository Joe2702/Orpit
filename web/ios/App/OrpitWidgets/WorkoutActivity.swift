import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// The workout going on: the set to do now and a button to tick it, or the
/// rest counting down with 15 seconds more and Skip. On the Lock Screen, in
/// the Dynamic Island, and in the Smart Stack of a watch.
struct WorkoutActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutAttributes.self) { context in
            WorkoutLockView(context: context)
                .speaking(context.attributes)
                // Clear, like the phone's own notifications and Orpit's bars.
                .activityBackgroundTint(.black.opacity(0.2))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(Self.link)
        } dynamicIsland: { context in
            let a = context.attributes, s = context.state
            let resting = context.resting
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "dumbbell.fill")
                        .foregroundStyle(Palette.workouts)
                        .padding(.leading, 4)
                        .accessibilityHidden(true)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Elapsed(since: a.startedAt)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.secondary)
                        .padding(.trailing, 4)
                        .counting(a)
                }
                DynamicIslandExpandedRegion(.center) {
                    Text(s.name).font(.subheadline.weight(.semibold)).lineLimit(1).speaking(a)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    WorkoutNow(context: context).padding(.horizontal, 4).speaking(a)
                }
            } compactLeading: {
                if let until = resting { RestRing(until: until, total: s.restTotal) } else {
                    Image(systemName: "dumbbell.fill").foregroundStyle(Palette.workouts).accessibilityLabel(s.name)
                }
            } compactTrailing: {
                Group {
                    if let until = resting { Countdown(until: until) } else { Elapsed(since: a.startedAt) }
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(resting == nil ? Color.primary : Palette.workouts)
                // A running clock asks for all the room there is. Past an hour
                // it's drawn smaller to fit it, not cut off.
                .minimumScaleFactor(0.7)
                .frame(maxWidth: 46)
                .counting(a)
            } minimal: {
                if let until = resting { RestRing(until: until, total: s.restTotal) } else {
                    Image(systemName: "dumbbell.fill").foregroundStyle(Palette.workouts).accessibilityLabel(s.name)
                }
            }
            .widgetURL(Self.link)
            .keylineTint(Palette.workouts)
        }
    }

    static let link = URL(string: "orbit://open/live")
}

extension ActivityViewContext where Attributes == WorkoutAttributes {
    /// When the rest ends, while there is one. The card goes stale at that moment and is drawn again.
    var resting: Date? { isStale ? nil : state.restUntil.flatMap { $0 > Date() ? $0 : nil } }
}

private extension View {
    /// In the app's language, digits and direction, whatever the phone's are.
    func speaking(_ a: WorkoutAttributes) -> some View {
        environment(\.layoutDirection, a.rtl ? .rightToLeft : .leftToRight)
            .counting(a)
    }

    /// In its digits only, where the phone puts the clock at one end by its
    /// own direction: turned the other way, it would leave that end.
    func counting(_ a: WorkoutAttributes) -> some View {
        environment(\.locale, Locale(page: a.locale))
    }
}

struct WorkoutLockView: View {
    let context: ActivityViewContext<WorkoutAttributes>

    var body: some View {
        let s = context.state
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Image(systemName: "dumbbell.fill").foregroundStyle(Palette.workouts).accessibilityHidden(true)
                Text(s.name).font(.subheadline.weight(.semibold)).lineLimit(1)
                Text(s.count).font(.subheadline).foregroundStyle(.secondary).lineLimit(1).layoutPriority(1)
                Spacer(minLength: 8)
                Elapsed(since: context.attributes.startedAt)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.secondary)
                    // Dimmed, the phone writes "13 minutes" for it.
                    .frame(maxWidth: 88)
                    .minimumScaleFactor(0.8)
            }
            WorkoutNow(context: context)
        }
        .padding(16)
    }
}

/// What to do now: a set to tick, or a rest to wait out.
struct WorkoutNow: View {
    let context: ActivityViewContext<WorkoutAttributes>

    var body: some View {
        let a = context.attributes, s = context.state
        if let until = context.resting {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 0) {
                        Countdown(until: until, align: .leading)
                            .font(.system(.title, design: .rounded).weight(.bold))
                            .foregroundStyle(Palette.workouts)
                        if let step = s.step {
                            // Verbatim: as a pattern to fill in, Arabic comes out left to right.
                            Text(verbatim: "\(a.word("next")): \(step.ex)")
                                .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                    Button(intent: RestIntent(add: 15)) {
                        Text(verbatim: "+\(OrpitDigits.shape("15", a.locale.contains("arab") ? "arab" : nil))")
                            .monospacedDigit().padding(.horizontal, 4)
                    }
                    .tint(.primary)
                    .buttonStyle(.bordered)
                    .accessibilityLabel(a.word("more"))
                    Button(intent: RestIntent(add: 0)) { Text(a.word("skip")).padding(.horizontal, 4) }
                        .tint(Palette.workouts)
                        .foregroundStyle(Palette.onAccent)
                        .buttonStyle(.borderedProminent)
                }
                .font(.subheadline.weight(.semibold))
                .buttonBorderShape(.capsule)
                ProgressView(timerInterval: until.addingTimeInterval(-s.restTotal)...until, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                    .tint(Palette.workouts)
                    .accessibilityHidden(true)
            }
        } else if let step = s.step {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(step.ex).font(.headline).lineLimit(1)
                    Text(verbatim: step.ready ? "\(step.line) · \(step.aim)" : step.line)
                        .font(.subheadline).monospacedDigit().foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 0)
                if step.ready {
                    Button(intent: TickSetIntent(set: step.id)) {
                        Label(a.word("done"), systemImage: "checkmark").padding(.horizontal, 4)
                    }
                    .font(.subheadline.weight(.semibold))
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .tint(Palette.workouts)
                    .foregroundStyle(Palette.onAccent)
                } else {
                    // Its numbers have to be typed: a tap opens Orpit on it.
                    Image(systemName: "chevron.forward").foregroundStyle(.secondary).accessibilityLabel(a.word("type"))
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 2) {
                Text(s.total > 0 ? a.word("all") : a.word("empty")).font(.headline)
                if s.total > 0 { Text(a.word("finish")).font(.subheadline).foregroundStyle(.secondary) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Runs by itself, down to zero.
private struct Countdown: View {
    let until: Date
    var align: TextAlignment = .trailing
    var body: some View {
        Text(timerInterval: Date()...max(until, Date()), countsDown: true, showsHours: false)
            .monospacedDigit()
            .multilineTextAlignment(align)
    }
}

private struct Elapsed: View {
    let since: Date
    var body: some View {
        Text(since, style: .timer).monospacedDigit().multilineTextAlignment(.trailing).lineLimit(1)
    }
}

private struct RestRing: View {
    let until: Date
    let total: Double
    var body: some View {
        ProgressView(timerInterval: until.addingTimeInterval(-total)...until, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
            .progressViewStyle(.circular)
            .tint(Palette.workouts)
            .frame(width: 22, height: 22)
    }
}
