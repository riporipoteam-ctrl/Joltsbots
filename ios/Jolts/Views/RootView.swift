import SwiftUI

struct RootView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            AuroraBackground()
            if !store.booted {
                SplashView()
            } else if !store.signedIn {
                AuthView().transition(.opacity)
            } else {
                MainTabs().transition(.opacity)
            }
        }
        .animation(MotionAware.spring(reduceMotion), value: store.signedIn)
        .overlay(alignment: .top) { StatusBanner() }
        .preferredColorScheme(.dark)
    }
}

struct SplashView: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var glow = false

    var body: some View {
        VStack(spacing: 18) {
            ZStack {
                RoundedRectangle(cornerRadius: 30, style: .continuous)
                    .fill(Color.accentGradient)
                    .frame(width: 96, height: 96)
                    .shadow(color: Color.violet.opacity(0.6), radius: glow ? 34 : 18, x: 0, y: 0)
                Image(systemName: "bolt.fill").font(.system(size: 44, weight: .bold)).foregroundStyle(.white)
            }
            Text("jolts").font(.system(size: 40, weight: .heavy, design: .rounded)).foregroundStyle(.white)
            ProgressView().tint(.white.opacity(0.7))
        }
        .scaleEffect(glow ? 1.02 : 0.98)
        .animation(reduceMotion ? nil : .easeInOut(duration: 1.1).repeatForever(autoreverses: true), value: glow)
        .onAppear { glow = true }
    }
}

/// Signed-in shell: native tab bar (Liquid Glass on iOS 26) over the three areas.
struct MainTabs: View {
    @State private var tab = 0

    var body: some View {
        TabView(selection: $tab) {
            RosterView()
                .tabItem { Label("Team", systemImage: "person.3.fill") }
                .tag(0)
            PlanView()
                .tabItem { Label("Plan", systemImage: "sparkles") }
                .tag(1)
            ProfileView()
                .tabItem { Label("You", systemImage: "person.crop.circle.fill") }
                .tag(2)
        }
        .tint(Color(hex: "A18DFF"))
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
                .padding(.horizontal, 16).padding(.vertical, 12)
                .glassChrome(Capsule(), tint: Color.danger)
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 16)
            .padding(.top, 4)
            .accessibilityHint("Tap to dismiss")
            .transition(.move(edge: .top).combined(with: .opacity))
            .animation(.spring(response: 0.35, dampingFraction: 0.82), value: store.lastError)
        }
    }
}
