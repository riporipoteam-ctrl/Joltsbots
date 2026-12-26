import Foundation

/// Build-time values. CI overwrites this file with the GEMINI_API_KEY repository secret
/// before it builds the app. The placeholder stays empty in the repository.
enum Secrets {
    static let geminiKey = ""
}
