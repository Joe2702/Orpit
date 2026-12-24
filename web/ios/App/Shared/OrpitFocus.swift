import Foundation

/// The sections a Focus is hiding just now ("Hide Money" in Work, say), by the
/// app's own names for them. Written by the Focus filter (App/FocusFilter.swift)
/// to the App Group, so the widgets hide them too.
enum OrpitFocus {
    private static let url = OrpitStore.file("focus_v1.json")

    static func hidden() -> Set<String> {
        guard let url else { return [] }
        var out: Set<String> = []
        OrpitStore.coordinate(url, writing: false) { u in
            guard let bytes = try? Data(contentsOf: u) else { return }
            out = Set((try? JSONDecoder().decode([String].self, from: bytes)) ?? [])
        }
        return out
    }

    /// Whether that changed anything.
    @discardableResult
    static func hide(_ sections: Set<String>) -> Bool {
        guard let url, sections != hidden(), let bytes = try? JSONEncoder().encode(sections.sorted()) else { return false }
        OrpitStore.coordinate(url, writing: true) { u in try? bytes.write(to: u, options: .atomic) }
        return true
    }
}
