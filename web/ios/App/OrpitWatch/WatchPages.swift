import SwiftUI
#if os(watchOS)
import WatchKit
#endif

/// The app's dark colours (web/src/theme.css): a watch has no light look.
enum Tone {
    static let accent = Color(red: 0x7D / 255, green: 0x97 / 255, blue: 0xFB / 255)
    static let workouts = Color(red: 0xEA / 255, green: 0x8A / 255, blue: 0x76 / 255)
    static let onAccent = Color(red: 0x0C / 255, green: 0x0C / 255, blue: 0x0F / 255)
    static let text2 = Color(red: 0xA2 / 255, green: 0xA2 / 255, blue: 0xAC / 255)
}

/// A tap on the wrist.
enum Tap {
    case done, undone, over
    func play() {
        #if os(watchOS)
        WKInterfaceDevice.current().play(self == .done ? .success : self == .undone ? .click : .notification)
        #endif
    }
}

/// Before the phone has said anything, or signed out.
struct NotYet: View {
    var body: some View {
        VStack(spacing: 8) {
            Image(systemName: "iphone").font(.title2).foregroundStyle(Tone.accent).accessibilityHidden(true)
            Text("Open Orpit on your iPhone").font(.headline)
            Text("Your habits and workout show here after that.").font(.footnote).foregroundStyle(Tone.text2)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 8)
    }
}

// MARK: - Habits

struct HabitsPage: View {
    let model: WatchModel

    var body: some View {
        // Drawn again at midnight, when a new day's habits are due.
        TimelineView(.explicit([Date(), OrpitDay.nextDay()])) { _ in
            let now = Date()
            let habits = model.habits(on: now)
            List {
                Section {
                    ForEach(habits) { habit in
                        Button {
                            (habit.done ? Tap.undone : .done).play()
                            withAnimation { model.set(habit, done: !habit.done, on: now) }
                        } label: {
                            HStack(spacing: 10) {
                                Image(systemName: habit.done ? "checkmark.circle.fill" : "circle")
                                    .font(.title3)
                                    .foregroundStyle(habit.done ? Tone.accent : Tone.text2)
                                    .contentTransition(.symbolEffect(.replace))
                                Text(habit.name)
                                    .foregroundStyle(habit.done ? Tone.text2 : .primary)
                                    .lineLimit(2)
                                Spacer(minLength: 0)
                            }
                        }
                        .accessibilityAddTraits(habit.done ? .isSelected : [])
                    }
                } header: {
                    Text(line(habits)).font(.footnote).textCase(nil)
                }
            }
            .navigationTitle(model.data?.word("today") ?? "")
        }
    }

    /// "3 of 6 done", as the widgets say it.
    private func line(_ habits: [TodayHabit]) -> String {
        guard let d = model.data else { return "" }
        let done = habits.filter(\.done).count
        if habits.isEmpty { return d.word("noneDue") }
        if done == habits.count { return d.word("allDone") }
        return d.word("doneOf").replacingOccurrences(of: "{done}", with: d.num(done)).replacingOccurrences(of: "{due}", with: d.num(habits.count))
    }
}

// MARK: - The workout

struct WorkoutPage: View {
    let model: WatchModel
    @State private var now = Date()

    var body: some View {
        if let w = model.live {
            let until = w.rest.map { Date(timeIntervalSince1970: $0.until / 1000) }.flatMap { $0 > now ? $0 : nil }
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    if let until { Resting(model: model, w: w, until: until) } else { Now(model: model, w: w) }
                    // Last, so the button to press fits above it on every watch.
                    if !w.steps.isEmpty { Text(w.count).font(.footnote).foregroundStyle(Tone.text2) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 4)
            }
            .navigationTitle(w.name)
            .task(id: w.rest) {
                now = Date()
                guard let end = w.rest.map({ Date(timeIntervalSince1970: $0.until / 1000) }), end > now else { return }
                try? await Task.sleep(for: .seconds(end.timeIntervalSinceNow))
                guard !Task.isCancelled else { return }
                now = Date()
                // Not for one that ended while the watch was asleep.
                if now.timeIntervalSince(end) < 2 { Tap.over.play() }
            }
        } else {
            VStack(spacing: 8) {
                Image(systemName: "dumbbell.fill").font(.title2).foregroundStyle(Tone.workouts).accessibilityHidden(true)
                Text(model.data?.word("noWorkout") ?? "").font(.headline)
                Text(model.data?.word("startOne") ?? "").font(.footnote).foregroundStyle(Tone.text2)
            }
            .multilineTextAlignment(.center)
            .padding(.horizontal, 8)
        }
    }
}

/// The set to do now.
private struct Now: View {
    let model: WatchModel
    let w: LiveWorkout

    var body: some View {
        if let step = w.steps.first {
            VStack(alignment: .leading, spacing: 2) {
                Text(step.ex).font(.headline).lineLimit(2)
                Text(step.line).font(.footnote).foregroundStyle(Tone.text2)
                if step.ready {
                    Text(step.aim).font(.system(.title2, design: .rounded).weight(.bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                }
            }
            if step.ready {
                Button {
                    Tap.done.play()
                    withAnimation { model.tick(step) }
                } label: {
                    Label(w.word("done"), systemImage: "checkmark").font(.headline).frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .tint(Tone.workouts)
                .foregroundStyle(Tone.onAccent)
            } else {
                // Its numbers have to be typed.
                Label(w.word("type"), systemImage: "iphone").font(.footnote).foregroundStyle(Tone.text2)
            }
        } else {
            Text(w.total > 0 ? w.word("all") : w.word("empty")).font(.headline)
            if w.total > 0 { Text(w.word("finish")).font(.footnote).foregroundStyle(Tone.text2) }
        }
    }
}

/// The rest counting down.
private struct Resting: View {
    let model: WatchModel
    let w: LiveWorkout
    let until: Date

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(w.word("rest")).font(.footnote.weight(.semibold)).foregroundStyle(Tone.workouts)
            Text(timerInterval: Date()...max(until, Date()), countsDown: true, showsHours: false)
                .font(.system(size: 44, weight: .bold, design: .rounded))
                .monospacedDigit()
                .minimumScaleFactor(0.6)
            ProgressView(timerInterval: until.addingTimeInterval(-max(1, w.rest?.total ?? 1))...until, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                .tint(Tone.workouts)
                .accessibilityHidden(true)
        }
        HStack(spacing: 8) {
            Button {
                Tap.undone.play()
                model.rest(add: 15)
            } label: {
                Text(verbatim: "+\(OrpitDigits.shape("15", w.digits))").monospacedDigit().frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered)
            .foregroundStyle(.primary)
            .accessibilityLabel(w.word("more"))
            Button {
                Tap.undone.play()
                withAnimation { model.rest(add: 0) }
            } label: {
                Text(w.word("skip")).frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(Tone.workouts)
            .foregroundStyle(Tone.onAccent)
        }
        .font(.headline)
        if let step = w.steps.first {
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: "\(w.word("next")): \(step.ex)").lineLimit(2)
                Text(verbatim: step.ready ? "\(step.line) · \(step.aim)" : step.line).monospacedDigit()
            }
            .font(.footnote)
            .foregroundStyle(Tone.text2)
        }
    }
}
