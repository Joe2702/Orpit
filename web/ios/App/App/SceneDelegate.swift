import Capacitor
import CoreSpotlight
import UIKit

/// The app's window, made from Main.storyboard (Info.plist's scene manifest
/// names this class and the storyboard). iOS 27 opens an app built with its
/// SDK only if it uses scenes; before, the app delegate owned the window.
///
/// Orpit's own orbit:// links wait for the page to take them (OrpitLinks). A
/// choice made from the app's icon and something found in the phone's search
/// each carry one. Sign-in callbacks and Universal Links reach Capacitor as
/// they did through the app delegate, both when they open the app and while
/// it's running.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        if let context = connectionOptions.urlContexts.first {
            forward(context)
        }
        if let activity = connectionOptions.userActivities.first {
            carryOn(activity)
        }
        if let item = connectionOptions.shortcutItem {
            OrpitLinks.follow(URL(string: item.type))
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        URLContexts.forEach { forward($0) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        carryOn(userActivity)
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        completionHandler(OrpitLinks.follow(URL(string: shortcutItem.type)))
    }

    private func carryOn(_ activity: NSUserActivity) {
        if activity.activityType == CSSearchableItemActionType {
            let link = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String
            OrpitLinks.follow(link.flatMap { URL(string: $0) })
            return
        }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity) { _ in }
    }

    private func forward(_ context: UIOpenURLContext) {
        if OrpitLinks.follow(context.url) { return }
        var options: [UIApplication.OpenURLOptionsKey: Any] = [.openInPlace: context.options.openInPlace]
        if let source = context.options.sourceApplication { options[.sourceApplication] = source }
        if let annotation = context.options.annotation { options[.annotation] = annotation }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: context.url, options: options)
    }
}
