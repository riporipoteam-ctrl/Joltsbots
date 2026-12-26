import Foundation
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
