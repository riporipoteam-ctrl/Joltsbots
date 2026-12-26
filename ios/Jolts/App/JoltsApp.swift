import SwiftUI
import BackgroundTasks
import UserNotifications

@main
struct JoltsApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var store = AppStore()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .preferredColorScheme(.dark)
                .tint(.joltsAccent)
                .task {
                    #if DEBUG
                    DebugLaunch.apply(store)
                    #endif
                    await store.boot()
                    #if DEBUG
                    await DebugLaunch.afterBoot(store)
                    #endif
                }
                .onChange(of: phase) { _, p in
                    if p == .active { Task { await store.refreshAll() } }
                    if p == .background { store.persist(); AppDelegate.scheduleRefresh() }
                }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    static let refreshId = "app.jolts.ios.refresh"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshId, using: nil) { task in
            Self.handleRefresh(task as! BGAppRefreshTask)
        }
        return true
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    /// iOS decides when (and whether) background refresh runs; it's best-effort, not real push.
    static func scheduleRefresh() {
        let req = BGAppRefreshTaskRequest(identifier: refreshId)
        req.earliestBeginDate = Date(timeIntervalSinceNow: 15 * 60)
        try? BGTaskScheduler.shared.submit(req)
    }

    static func handleRefresh(_ task: BGAppRefreshTask) {
        scheduleRefresh()
        let work = Task { @MainActor in
            let store = AppStore()
            store.api.token = Keychain.get()
            if store.api.token != nil {
                if let m = try? await store.api.me() { store.me = m.user }
                await store.checkNotifications()
            }
            task.setTaskCompleted(success: true)
        }
        task.expirationHandler = { work.cancel() }
    }
}

#if DEBUG
/// Debug-only launch arguments used by CI to point the simulator at a local server and
/// open specific screens for screenshots. Not compiled into the Release .ipa.
enum DebugLaunch {
    static func value(_ key: String) -> String? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: "-\(key)"), i + 1 < args.count else { return nil }
        return args[i + 1]
    }

    @MainActor static func apply(_ store: AppStore) {
        if let u = value("serverURL") { UserDefaults.standard.set(u, forKey: APIClient.baseURLKey); store.baseURLString = u }
        if let t = value("authToken") { Keychain.set(t) }
        if value("signedOut") != nil { Keychain.set(nil) }
        if let tab = value("tab"), let i = Int(tab) { store.selectedTab = i }
    }

    @MainActor static func afterBoot(_ store: AppStore) async {
        if let c = value("openChat") {
            store.autoOpenChatId = c == "group" ? store.chats.first(where: { $0.isGroup })?.id : store.chats.first(where: { !$0.isGroup })?.id
        }
        if let j = value("openJolt") {
            store.autoOpenJoltId = store.jolts.first(where: { j == "main" ? ($0.isMain ?? false) : !($0.isMain ?? false) })?.id
            store.autoOpenComputer = value("computer") != nil
        }
    }
}
#endif
