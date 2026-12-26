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
            } else {
                MainTabs().transition(.opacity)
            }
        }
        .animation(MotionAware.spring(reduceMotion), value: store.signedIn)
        .overlay(alignment: .top) { StatusBanner() }
    }
}

struct StatusBanner: View {
    @EnvironmentObject private var store: AppStore
    var body: some View {
        if let e = store.lastError {
            Button { store.lastError = nil } label: {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                    Text(e).lineLimit(3).multilineTextAlignment(.leading)
                }
                .font(.footnote.weight(.medium))
                .foregroundStyle(.white)
                .padding(.horizontal, 14).padding(.vertical, 10)
                .background(Capsule().fill(Color(hex: "#D9485F")))
                .shadow(color: .black.opacity(0.18), radius: 10, y: 4)
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 16)
            .padding(.top, 4)
            .accessibilityHint("Tap to dismiss")
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}

struct MainTabs: View {
    @EnvironmentObject private var store: AppStore
    var body: some View {
        TabView(selection: $store.selectedTab) {
            RosterView()
                .tabItem { Label("Team", systemImage: "person.3.fill") }.tag(0)
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }.tag(1)
        }
    }
}
