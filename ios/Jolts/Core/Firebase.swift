import Foundation
import Security
import FirebaseCore

/// Public Firebase settings for the ripoai-dff5d project. These values are not secrets:
/// every client app ships them. Access is controlled by Firebase Auth and database rules.
enum FirebaseConfig {
    static let apiKey = "AIzaSyA-4hkATjzLE-nS0eDf09qs_8MWGc_iRPA"
    static let appID = "1:142008911833:web:fd73df454c5e66fe4abbc8"
    static let senderID = "142008911833"
    static let projectID = "ripoai-dff5d"
    static let databaseURL = "https://ripoai-dff5d-default-rtdb.firebaseio.com"

    static func configure() {
        guard FirebaseApp.app() == nil else { return }
        let options = FirebaseOptions(googleAppID: appID, gcmSenderID: senderID)
        options.apiKey = apiKey
        options.projectID = projectID
        options.databaseURL = databaseURL
        FirebaseApp.configure(options: options)
    }
}

/// Small Keychain store for the user's own Gemini API key. Sessions are kept by Firebase Auth.
enum Keychain {
    static func get(_ account: String) -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: account,
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    static func set(_ value: String?, _ account: String) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: account]
        SecItemDelete(base as CFDictionary)
        guard let value, !value.isEmpty else { return }
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }
}
