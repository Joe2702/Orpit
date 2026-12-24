import Capacitor
import CoreSpotlight
import UIKit

/// The links that open Orpit at a place in it, the choices on the app's icon,
/// Orpit's things in the phone's search, and what the phone's Focus hides.
/// Used by web/src/lib/phone.ts.
///
/// - link(): the orbit:// link that's waiting, once. A window event, "orpitlink",
///   says when one arrives.
/// - quick({ items }): what holding the app's icon offers, up to four, in the app's language.
/// - index({ kind, items }): the things of one kind the phone's search can
///   find, replacing what it had of that kind. None: that kind is taken out.
/// - focus(): the sections the Focus that's on hides, { hidden }. A window event,
///   "orpitfocus", says when that changes.
/// - forget(): everything out of the phone's search, and off the icon.
@objc(OrbitPhonePlugin)
public class OrbitPhonePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitPhonePlugin"
    public let jsName = "OrbitPhone"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "link", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "quick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "index", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "focus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "forget", returnType: CAPPluginReturnPromise),
    ]

    /// Kept encrypted while the phone is locked.
    private let search = CSSearchableIndex(name: "Orpit", protectionClass: .complete)

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            // An event of the window's own, so there's no listener to register
            // or lose: a link that comes before the page is up waits to be taken.
            OrpitLinks.arrived = { self?.bridge?.triggerWindowJSEvent(eventName: "orpitlink") }
            OrpitFocusFilter.changed = { self?.bridge?.triggerWindowJSEvent(eventName: "orpitfocus") }
        }
    }

    @objc func link(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(OrpitLinks.take().map { ["url": $0] } ?? [:]) }
    }

    @objc func quick(_ call: CAPPluginCall) {
        let items = (call.getArray("items") ?? []).compactMap { $0 as? JSObject }.compactMap { item -> UIApplicationShortcutItem? in
            guard let link = item["link"] as? String, let title = item["title"] as? String, let icon = item["icon"] as? String else { return nil }
            return UIApplicationShortcutItem(type: link, localizedTitle: title, localizedSubtitle: nil, icon: UIApplicationShortcutIcon(systemImageName: icon))
        }
        DispatchQueue.main.async {
            UIApplication.shared.shortcutItems = items
            call.resolve()
        }
    }

    @objc func index(_ call: CAPPluginCall) {
        guard CSSearchableIndex.isIndexingAvailable(), let kind = call.getString("kind") else { return call.resolve() }
        let items = (call.getArray("items") ?? []).compactMap { $0 as? JSObject }.compactMap { item -> CSSearchableItem? in
            guard let link = item["link"] as? String, let title = item["title"] as? String else { return nil }
            let about = CSSearchableItemAttributeSet(contentType: .content)
            about.title = title
            about.displayName = title
            about.contentDescription = item["text"] as? String
            about.keywords = (item["words"] as? JSArray)?.compactMap { $0 as? String }
            if let at = item["at"] as? NSNumber { about.contentModificationDate = Date(timeIntervalSince1970: at.doubleValue / 1000) }
            let found = CSSearchableItem(uniqueIdentifier: link, domainIdentifier: kind, attributeSet: about)
            // Kept until Orpit takes it out: the phone drops things after a month by itself.
            found.expirationDate = .distantFuture
            return found
        }
        search.deleteSearchableItems(withDomainIdentifiers: [kind]) { [search] _ in
            guard !items.isEmpty else { return call.resolve() }
            search.indexSearchableItems(items) { error in
                if let error { call.reject(error.localizedDescription) } else { call.resolve() }
            }
        }
    }

    @objc func focus(_ call: CAPPluginCall) {
        call.resolve(["hidden": OrpitFocus.hidden().sorted()])
    }

    @objc func forget(_ call: CAPPluginCall) {
        DispatchQueue.main.async { UIApplication.shared.shortcutItems = [] }
        search.deleteAllSearchableItems { _ in call.resolve() }
    }
}
