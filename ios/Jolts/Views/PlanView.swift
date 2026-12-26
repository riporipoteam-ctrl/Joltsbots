import SwiftUI

/// S1 / S2 tiers, credits, daily reward and invites. S2 is never bought with money:
/// it unlocks with invites and credits only.
struct PlanView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        NavigationStack {
            ZStack {
                AuroraBackground()
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        header
                        statusCard
                        creditsCard
                        inviteCard
                        limitsCard
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 6)
                    .padding(.bottom, 120)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.hidden, for: .navigationBar)
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("PLAN").font(.system(size: 11, weight: .heavy)).tracking(2.4).foregroundStyle(.white.opacity(0.5))
            Text("S1 free.\nS2 earned.")
                .font(.system(size: 34, weight: .heavy, design: .rounded))
                .foregroundStyle(.white)
                .lineSpacing(0)
            Text("No cards and no PayPal. S2 unlocks with invites and credits only.")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.55))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 6)
    }

    private var statusCard: some View {
        HStack(spacing: 14) {
            ZStack {
                Circle()
                    .fill(store.s2Active ? AnyShapeStyle(Color.mintGradient) : AnyShapeStyle(Color.accentGradient))
                    .frame(width: 54, height: 54)
                Image(systemName: store.s2Active ? "sparkles" : "bolt.fill")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(.white)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(store.s2Active ? "S2 · Gemini Helium is active" : "S1 · Gemini Hydrogen")
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(.white)
                Text(store.s2Active ? "\(store.s2DaysLeft) days left. New messages try the Helium chain first." : "Free for everyone who signs up.")
                    .font(.system(size: 12))
                    .foregroundStyle(.white.opacity(0.5))
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private var creditsCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionTitle(title: "Credits", detail: "Earned, never bought")
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("\(store.credits)")
                    .font(.system(size: 46, weight: .heavy, design: .rounded))
                    .foregroundStyle(.white)
                Text("credits").font(.subheadline.weight(.medium)).foregroundStyle(.white.opacity(0.5))
            }
            Button {
                Task { await store.claimDailyReward() }
            } label: {
                Label(store.dailyRewardAvailable ? "Claim daily +\(AppStore.dailyRewardCredits)" : "Daily reward claimed",
                      systemImage: store.dailyRewardAvailable ? "gift.fill" : "checkmark.seal.fill")
            }
            .buttonStyle(GhostButtonStyle())
            .disabled(!store.dailyRewardAvailable)

            Button {
                Task { await store.unlockS2() }
            } label: {
                Label("Unlock \(AppStore.s2DaysPerReward) days of S2 for \(AppStore.s2CreditsPerWeek) credits", systemImage: "sparkles")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(store.credits < AppStore.s2CreditsPerWeek)

            Text("Daily check-in: \(AppStore.dailyRewardCredits) credits a day. S2 for a week: \(AppStore.s2CreditsPerWeek) credits. Max effort: \(EffortLevel.max.credits) credits per message.")
                .font(.system(size: 11))
                .foregroundStyle(.white.opacity(0.42))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private var inviteCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title: "Invite friends", detail: store.inviteCount > 0 ? "\(store.inviteCount) joined" : nil)
            Text("Share your code. When a friend signs up with it, you get \(AppStore.s2DaysPerReward) days of S2 and \(AppStore.inviteCredits) credits.")
                .font(.system(size: 13))
                .foregroundStyle(.white.opacity(0.55))
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Text(store.me?.inviteCode ?? "—")
                    .font(.system(size: 20, weight: .heavy, design: .monospaced))
                    .foregroundStyle(.white)
                    .tracking(1.5)
                Spacer(minLength: 6)
                ShareLink(item: shareText) {
                    Label("Share", systemImage: "square.and.arrow.up")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Capsule().fill(Color.violet.opacity(0.55)))
                }
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.white.opacity(0.06)))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.white.opacity(0.10), lineWidth: 1))
            Text("Your friend types the code in the sign-up form. Invite rewards need the invite index to be readable in the jolts database.")
                .font(.system(size: 11))
                .foregroundStyle(.white.opacity(0.4))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private var shareText: String {
        let code = store.me?.inviteCode ?? ""
        return "Join me on jolts — AI teammates you message like coworkers. Sign up with my invite code: \(code)"
    }

    private var limitsCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title: "What S1 and S2 include")
            HStack {
                Text("LIMIT").font(.system(size: 10, weight: .bold)).foregroundStyle(.white.opacity(0.35))
                Spacer()
                Text("S1").font(.system(size: 11, weight: .heavy)).foregroundStyle(.white.opacity(0.5)).frame(width: 70, alignment: .trailing)
                Text("S2").font(.system(size: 11, weight: .heavy)).foregroundStyle(Color.aqua).frame(width: 74, alignment: .trailing)
            }
            Divider().overlay(Color.white.opacity(0.08))
            limitRow("Jolts", s1: "3", s2: "12")
            limitRow("Running in parallel", s1: "2", s2: "6")
            limitRow("Browsers at once", s1: "1", s2: "3")
            limitRow("Routines", s1: "3", s2: "20")
            limitRow("Connectors", s1: "2", s2: "12")
            limitRow("Memory items", s1: "30", s2: "200")
            limitRow("Requests a day", s1: "60", s2: "150")
            limitRow("Effort levels", s1: "Low – High", s2: "Low – Max")
            Text("These are the jolts server tier limits. On the iPhone app chats run straight on the app's Gemini key, so Gemini's own free-tier quota is the hard ceiling.")
                .font(.system(size: 11))
                .foregroundStyle(.white.opacity(0.4))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 4)
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private func limitRow(_ title: String, s1: String, s2: String) -> some View {
        HStack {
            Text(title).font(.system(size: 13, weight: .medium)).foregroundStyle(.white.opacity(0.7))
            Spacer()
            Text(s1).font(.system(size: 13, weight: .semibold, design: .rounded)).foregroundStyle(.white.opacity(0.5)).frame(width: 70, alignment: .trailing)
            Text(s2).font(.system(size: 13, weight: .bold, design: .rounded)).foregroundStyle(Color.aqua).frame(width: 74, alignment: .trailing)
        }
    }
}
