import SwiftUI

@main
struct JoltsApp: App {
    @StateObject private var store: AppStore

    init() {
        // Firebase has to be ready before AppStore builds Backend.
        // A default value on store would run first and crash on launch.
        FirebaseConfig.configure()
        _store = StateObject(wrappedValue: AppStore())
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .tint(.joltsAccent)
                .task { await store.boot() }
        }
    }
}
