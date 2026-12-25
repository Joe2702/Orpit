import Capacitor
import UIKit
import WebKit

/// Apple's own menu for an item held on the page (web/src/lib/hold.ts).
///
/// The page says what's under a finger as it lands; if the finger stays, iOS
/// asks for a menu, and the item lifts off the page with its choices.
///
/// - arm({ id, x, y, w, h, radius, dark, rtl, items }): the item under the
///   finger, in the web view's points, and its choices ({ title, icon, danger }).
/// - disarm(): the finger's gone.
/// - A window event, "orpitmenu", answers: { id, phase: "open" | "pick" | "end", pick }.
@objc(OrbitMenuPlugin)
public class OrbitMenuPlugin: CAPPlugin, CAPBridgedPlugin, UIContextMenuInteractionDelegate {
    public let identifier = "OrbitMenuPlugin"
    public let jsName = "OrbitMenu"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "arm", returnType: CAPPluginReturnNone),
        CAPPluginMethod(name: "disarm", returnType: CAPPluginReturnNone),
    ]

    private struct Choice {
        let title: String
        let icon: String?
        let danger: Bool
    }

    private struct Item {
        let id: Int
        let box: CGRect
        let radius: CGFloat
        let dark: Bool
        let rtl: Bool
        let choices: [Choice]
        let at = Date()
    }

    private var armed: Item?
    /// The one whose menu is showing, and the picture of it that's lifted.
    private var showing: Item?
    private var picture: UIView?
    private var removed = false

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            guard let self, let page = self.bridge?.webView else { return }
            page.addInteraction(UIContextMenuInteraction(delegate: self))
        }
    }

    @objc func arm(_ call: CAPPluginCall) {
        let choices = (call.getArray("items") ?? []).compactMap { $0 as? JSObject }.compactMap { item -> Choice? in
            guard let title = item["title"] as? String else { return nil }
            return Choice(title: title, icon: item["icon"] as? String, danger: item["danger"] as? Bool ?? false)
        }
        let item = Item(
            id: call.getInt("id") ?? 0,
            box: CGRect(x: call.getDouble("x") ?? 0, y: call.getDouble("y") ?? 0, width: call.getDouble("w") ?? 0, height: call.getDouble("h") ?? 0),
            radius: call.getDouble("radius") ?? 16,
            dark: call.getBool("dark") ?? true,
            rtl: call.getBool("rtl") ?? false,
            choices: choices
        )
        DispatchQueue.main.async { self.armed = item }
    }

    @objc func disarm(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.armed = nil }
    }

    private func tell(_ id: Int, _ phase: String, pick: Int = -1) {
        bridge?.triggerWindowJSEvent(eventName: "orpitmenu", data: "{\"id\":\(id),\"phase\":\"\(phase)\",\"pick\":\(pick)}")
    }

    // MARK: The menu

    public func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
        guard let item = armed, !item.choices.isEmpty, item.box.contains(location), item.at.timeIntervalSinceNow > -3, let page = interaction.view else { return nil }
        showing = item
        removed = false
        // Only what's on screen: a row half under the top of the page is lifted
        // as far as it shows. And only the page: the tab bar is over it.
        let sheet = (page as? WKWebView)?.scrollView ?? page
        picture = sheet.resizableSnapshotView(from: page.convert(item.box.intersection(page.bounds), to: sheet), afterScreenUpdates: false, withCapInsets: .zero)
        // The app has a theme of its own, whatever the phone's.
        page.window?.overrideUserInterfaceStyle = item.dark ? .dark : .light
        return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
            UIMenu(children: item.choices.enumerated().map { i, choice in
                UIAction(title: choice.title, image: choice.icon.flatMap { UIImage(systemName: $0) }, attributes: choice.danger ? .destructive : []) { _ in
                    self?.removed = choice.danger
                    self?.tell(item.id, "pick", pick: i)
                }
            })
        }
    }

    private func lifted(_ interaction: UIContextMenuInteraction) -> UITargetedPreview? {
        guard let item = showing, let picture, let page = interaction.view else { return nil }
        let box = item.box.intersection(page.bounds)
        let look = UIPreviewParameters()
        look.backgroundColor = .clear
        look.visiblePath = UIBezierPath(roundedRect: CGRect(origin: .zero, size: box.size), cornerRadius: item.radius)
        return UITargetedPreview(view: picture, parameters: look, target: UIPreviewTarget(container: page, center: CGPoint(x: box.midX, y: box.midY)))
    }

    public func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration, highlightPreviewForItemWithIdentifier identifier: any NSCopying) -> UITargetedPreview? {
        lifted(interaction)
    }

    /// Back to its place, unless it was just deleted from it.
    public func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration, dismissalPreviewForItemWithIdentifier identifier: any NSCopying) -> UITargetedPreview? {
        removed ? nil : lifted(interaction)
    }

    public func contextMenuInteraction(_ interaction: UIContextMenuInteraction, willDisplayMenuFor configuration: UIContextMenuConfiguration, animator: (any UIContextMenuInteractionAnimating)?) {
        if let item = showing { tell(item.id, "open") }
        guard let rtl = showing?.rtl else { return }
        let side = {
            for window in interaction.view?.window?.windowScene?.windows ?? [] {
                for view in window.subviews where !(view === window.rootViewController?.view) { view.start(from: rtl) }
            }
        }
        side()
        DispatchQueue.main.async(execute: side)
    }

    public func contextMenuInteraction(_ interaction: UIContextMenuInteraction, willEndFor configuration: UIContextMenuConfiguration, animator: (any UIContextMenuInteractionAnimating)?) {
        guard let item = showing else { return }
        let window = interaction.view?.window
        let done = { [weak self] in
            self?.tell(item.id, "end")
            // Another may have been held while this one settled back: the theme
            // and the picture are that one's now.
            guard self?.showing?.id == item.id else { return }
            window?.overrideUserInterfaceStyle = .unspecified
            self?.showing = nil
            self?.picture = nil
        }
        if let animator { animator.addCompletion(done) } else { done() }
    }
}

extension UIView {
    /// Apple's own menus and questions start from the side of the phone's
    /// language. The app has one of its own, so they're told, part by part.
    func start(from right: Bool) {
        semanticContentAttribute = right ? .forceRightToLeft : .forceLeftToRight
        if let words = self as? UILabel, words.textAlignment != .center { words.textAlignment = right ? .right : .left }
        setNeedsLayout()
        subviews.forEach { $0.start(from: right) }
    }

    /// Every piece of text in it.
    var labels: [UILabel] {
        subviews.flatMap { ($0 as? UILabel).map { [$0] } ?? $0.labels }
    }
}
