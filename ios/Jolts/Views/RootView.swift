import SwiftUI

struct RootView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            Color.joltsBG.ignoresSafeArea()
            if !store.booted {
                ProgressView().controlSize(.large)
            } else if !store.signedIn {
                AuthView().transition(.opacity)
            } else if store.needsOnboarding {
                OnboardingView().transition(.move(edge: .trailing))
            } else {
                MainTabs()
            }
        }
        .animation(MotionAware.spring(reduceMotion), value: store.signedIn)
        .animation(MotionAware.spring(reduceMotion), value: store.needsOnboarding)
        .overlay(alignment: .top) { StatusBanner() }
    }
}

struct StatusBanner: View {
    @EnvironmentObject private var store: AppStore
    var body: some View {
        VStack(spacing: 6) {
            if store.offline {
                Label(store.outbox.isEmpty ? "Offline — showing saved chats" : "Offline — \(store.outbox.count) message(s) queued", systemImage: "wifi.slash")
                    .font(.footnote.weight(.semibold))
                    .padding(.horizontal, 14).padding(.vertical, 8)
                    .glassChrome(tint: .orange)
            }
            if let e = store.lastError {
                Button { store.lastError = nil } label: {
                    Label(e, systemImage: "exclamationmark.triangle").font(.footnote).lineLimit(3)
                        .padding(.horizontal, 14).padding(.vertical, 8)
                }
                .buttonStyle(.plain)
                .glassChrome(RoundedRectangle(cornerRadius: 16, style: .continuous), interactive: true, tint: .red)
                .padding(.horizontal)
                .accessibilityHint("Tap to dismiss")
            }
        }
        .padding(.top, 4)
    }
}

struct MainTabs: View {
    @EnvironmentObject private var store: AppStore
    var body: some View {
        TabView(selection: $store.selectedTab) {
            RosterView()
                .tabItem { Label("Team", systemImage: "person.3.fill") }.tag(0)
            RoutinesView()
                .tabItem { Label("Routines", systemImage: "clock.arrow.circlepath") }.tag(1)
            StoreView()
                .tabItem { Label("Store", systemImage: "puzzlepiece.extension.fill") }.tag(2)
            PlanView()
                .tabItem { Label("S1 / S2", systemImage: "bolt.fill") }.tag(3)
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }.tag(4)
        }
    }
}
