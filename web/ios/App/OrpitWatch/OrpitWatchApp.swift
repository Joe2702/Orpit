import SwiftUI

// Orpit on the Apple Watch: today's habits to tick off, and the workout going
// on. Both come from the phone (WatchTalk.swift), in the app's own words.

@main
struct OrpitWatchApp: App {
    @Environment(\.scenePhase) private var phase

    init() { WatchLink.shared.start() }

    var body: some Scene {
        WindowGroup { WatchHome(model: .shared) }
            .onChange(of: phase) { if phase == .active { WatchLink.shared.say() } }
    }
}

private struct WatchHome: View {
    let model: WatchModel
    private enum Page { case workout, habits }
    @State private var page = Page.habits

    var body: some View {
        if model.data == nil {
            NotYet()
        } else {
            let going = model.live != nil
            TabView(selection: $page) {
                NavigationStack { WorkoutPage(model: model) }.tag(Page.workout)
                NavigationStack { HabitsPage(model: model) }.tag(Page.habits)
            }
            .tabViewStyle(.verticalPage)
            // A workout starting is what the watch is looked at for.
            .onChange(of: going, initial: true) { page = going ? .workout : .habits }
            .environment(\.layoutDirection, model.data?.rtl == true ? .rightToLeft : .leftToRight)
            .environment(\.locale, Locale(page: model.data?.locale ?? "en"))
        }
    }
}
