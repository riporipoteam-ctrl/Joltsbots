import SwiftUI

/// First screen of the app: log in or sign up. Dark glass, no intro carousel.
struct AuthView: View {
    @EnvironmentObject private var store: AppStore
    @State private var mode = 0 // 0 log in, 1 sign up
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var invite = ""
    @State private var busy = false
    @State private var error: String?
    @State private var info: String?
    @FocusState private var focus: Field?

    private enum Field: Hashable { case name, email, password, invite }

    private var canSubmit: Bool {
        guard !busy else { return false }
        let mail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard mail.contains("@"), !password.isEmpty else { return false }
        if mode == 1 { return !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && password.count >= 6 }
        return true
    }

    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollView {
                VStack(spacing: 22) {
                    brand

                    modeSwitch

                    VStack(spacing: 12) {
                        if mode == 1 {
                            field(icon: "person.fill", placeholder: "Your name", text: $name, field: .name)
                                .textContentType(.name)
                                .textInputAutocapitalization(.words)
                        }
                        field(icon: "envelope.fill", placeholder: "Email", text: $email, field: .email)
                            .textContentType(.emailAddress)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        field(icon: "lock.fill", placeholder: mode == 1 ? "Password (6+ characters)" : "Password", text: $password, field: .password, secure: true)
                            .textContentType(mode == 1 ? .newPassword : .password)
                        if mode == 1 {
                            field(icon: "ticket.fill", placeholder: "Invite code (optional)", text: $invite, field: .invite)
                                .textInputAutocapitalization(.characters)
                                .autocorrectionDisabled()
                        }

                        if let error {
                            Label(error, systemImage: "exclamationmark.triangle.fill")
                                .font(.footnote.weight(.medium))
                                .foregroundStyle(Color(hex: "FF8098"))
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.top, 2)
                        }
                        if let info {
                            Text(info).font(.footnote).foregroundStyle(.white.opacity(0.6))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .padding(16)
                    .glassCard(radius: 26)

                    Button {
                        focus = nil
                        Task { await submit() }
                    } label: {
                        HStack(spacing: 8) {
                            if busy { ProgressView().tint(.white) }
                            Text(mode == 0 ? "Log in" : "Create account")
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!canSubmit)

                    if mode == 0 {
                        Button {
                            Task { await forgot() }
                        } label: {
                            Text("Forgot password?").font(.footnote.weight(.semibold)).foregroundStyle(Color(hex: "A18DFF"))
                        }
                        .disabled(email.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                    } else {
                        Text("Free to join. No card, no PayPal. S2 unlocks with invites and credits only.")
                            .font(.caption).foregroundStyle(.white.opacity(0.42)).multilineTextAlignment(.center)
                    }
                }
                .padding(.horizontal, 22)
                .padding(.bottom, 28)
                .frame(maxWidth: 460)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .onTapGesture { focus = nil }
    }

    private var brand: some View {
        VStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 26, style: .continuous)
                    .fill(Color.accentGradient)
                    .frame(width: 84, height: 84)
                    .shadow(color: Color.violet.opacity(0.55), radius: 24, x: 0, y: 10)
                Image(systemName: "bolt.fill").font(.system(size: 38, weight: .bold)).foregroundStyle(.white)
            }
            .padding(.top, 40)

            Text("jolts").font(.system(size: 42, weight: .heavy, design: .rounded)).foregroundStyle(.white)
            Text("AI teammates you message like coworkers.")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.55))
                .multilineTextAlignment(.center)
        }
    }

    private var modeSwitch: some View {
        HStack(spacing: 4) {
            modeButton(0, "Log in")
            modeButton(1, "Sign up")
        }
        .padding(4)
        .background(Capsule().fill(Color.white.opacity(0.06)))
        .overlay(Capsule().strokeBorder(Color.white.opacity(0.09), lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Log in or sign up")
    }

    private func modeButton(_ value: Int, _ title: String) -> some View {
        Button {
            withAnimation(.spring(response: 0.3, dampingFraction: 0.85)) { mode = value }
            error = nil
            info = nil
        } label: {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(mode == value ? Color.white : Color.white.opacity(0.55))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 10)
                .background(Capsule().fill(mode == value ? AnyShapeStyle(Color.accentGradient) : AnyShapeStyle(Color.clear)))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(mode == value ? .isSelected : [])
    }

    @ViewBuilder
    private func field(icon: String, placeholder: String, text: Binding<String>, field f: Field, secure: Bool = false) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon).font(.footnote.weight(.semibold)).foregroundStyle(.white.opacity(0.4)).frame(width: 18)
            Group {
                if secure {
                    SecureField("", text: text, prompt: Text(placeholder).foregroundStyle(.white.opacity(0.32)))
                        .textContentType(mode == 1 ? .newPassword : .password)
                } else {
                    TextField("", text: text, prompt: Text(placeholder).foregroundStyle(.white.opacity(0.32)))
                }
            }
            .foregroundStyle(.white)
            .focused($focus, equals: f)
            .submitLabel(f == .password ? .go : .next)
            .onSubmit {
                if f == .password { focus = nil; Task { await submit() } }
                else if mode == 1 && f == .name { focus = .email }
                else if f == .email && mode == 1 { focus = .password }
                else if f == .password && mode == 1 { focus = .invite }
                else { focus = .password }
            }
        }
        .fieldStyle(focused: focus == f)
    }

    private func submit() async {
        guard !busy else { return }
        busy = true; error = nil; info = nil
        defer { busy = false }
        let mail = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        do {
            if mode == 0 {
                try await store.signIn(email: mail, password: password)
            } else {
                try await store.signUp(email: mail, name: name.trimmingCharacters(in: .whitespacesAndNewlines), password: password, inviteCode: invite)
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func forgot() async {
        error = nil; info = nil
        let mail = email.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard mail.contains("@") else { error = "Type your email above first."; return }
        busy = true; defer { busy = false }
        do {
            try await store.backend.sendPasswordReset(email: mail)
            info = "If that email has an account, a reset link is on its way."
        } catch {
            self.error = error.localizedDescription
        }
    }
}
