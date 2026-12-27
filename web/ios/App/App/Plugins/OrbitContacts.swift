import Capacitor
import Contacts
import UIKit

/// The phone's contacts, for finding friends already on Orpit. Used by
/// web/src/lib/contacts.ts, only when someone taps to find friends there.
///
/// - read(): names, numbers and addresses, with the country a number written
///   without its code belongs to: { people, region }. Asks the phone's own
///   question the first time; { denied: true } when the answer is no. Someone
///   who shares only some contacts gives just those.
/// - settings(): the phone's settings for Orpit, to change that answer.
///
/// Nothing is kept here: the page looks them up once and lets them go.
@objc(OrbitContactsPlugin)
public class OrbitContactsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OrbitContactsPlugin"
    public let jsName = "OrbitContacts"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "settings", returnType: CAPPluginReturnPromise),
    ]

    private let store = CNContactStore()

    @objc func read(_ call: CAPPluginCall) {
        store.requestAccess(for: .contacts) { [store] allowed, _ in
            guard allowed else { return call.resolve(["denied": true]) }
            // Thousands of contacts take a moment: never on the main thread.
            DispatchQueue.global(qos: .userInitiated).async {
                let keys: [CNKeyDescriptor] = [
                    CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
                    CNContactPhoneNumbersKey as CNKeyDescriptor,
                    CNContactEmailAddressesKey as CNKeyDescriptor,
                ]
                var people: [JSObject] = []
                do {
                    try store.enumerateContacts(with: CNContactFetchRequest(keysToFetch: keys)) { contact, _ in
                        let phones = contact.phoneNumbers.map { $0.value.stringValue }
                        let emails = contact.emailAddresses.map { $0.value as String }
                        guard !phones.isEmpty || !emails.isEmpty else { return }
                        people.append([
                            "name": CNContactFormatter.string(from: contact, style: .fullName) ?? "",
                            "phones": phones,
                            "emails": emails,
                        ])
                    }
                } catch {
                    return call.reject(error.localizedDescription)
                }
                call.resolve(["people": people, "region": Locale.current.region?.identifier ?? ""])
            }
        }
    }

    @objc func settings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else { return call.resolve() }
            UIApplication.shared.open(url) { _ in call.resolve() }
        }
    }
}
