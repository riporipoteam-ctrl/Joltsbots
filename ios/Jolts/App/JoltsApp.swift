import SwiftUI

@main
struct JoltsApp: App {
    @StateObject private var store = AppStore()

    init() {
        FirebaseConfig.configure()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                // No forced style: light phones get the light UI, dark phones get the dark UI.
                .tint(.joltsAccent)
                .task { await store.boot() }
        }
    }
}
