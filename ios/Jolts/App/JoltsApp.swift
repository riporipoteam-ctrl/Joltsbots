import SwiftUI

@main
struct JoltsApp: App {
    @StateObject private var store = AppStore()
    @AppStorage("jolts.theme") private var themeRaw = AppTheme.system.rawValue

    init() {
        FirebaseConfig.configure()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                // nil = follow the device: light phones get light, dark phones get dark.
                .preferredColorScheme(AppTheme(rawValue: themeRaw)?.colorScheme)
                .tint(.joltsAccent)
                .task { await store.boot() }
        }
    }
}
