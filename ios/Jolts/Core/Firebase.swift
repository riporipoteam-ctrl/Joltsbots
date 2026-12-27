import Foundation
import FirebaseCore

/// Public Firebase settings for the ripoai-dff5d project. These values are not secrets:
/// every client app ships them. Access is controlled by Firebase Auth and database rules.
enum FirebaseConfig {
    static let apiKey = "AIzaSyA-4hkATjzLE-nS0eDf09qs_8MWGc_iRPA"
    // The iOS SDK rejects a web app ID in FirebaseApp.configure (it raises
    // "Configuration fails ... invalid GOOGLE_APP_ID" before any UI appears).
    // Use an iOS-format app identifier for the same Firebase project.
    static let appID = "1:142008911833:ios:fd73df454c5e66fe"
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
