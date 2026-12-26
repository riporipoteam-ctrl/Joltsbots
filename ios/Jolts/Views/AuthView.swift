import SwiftUI

/// First screen of the app: straight to log in. No intro, no onboarding.
/// Light by default, follows the device appearance automatically.
struct AuthView: View {
    @EnvironmentObject private var store: AppStore
    @State private var mode = 0 // 0 log in, 1 sign up
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @State private var info: String?
    @FocusState private var focus: Field?

    private enum Field: Hashable { case name, email, password }

    private var canSubmit: Bool {
        guard !busy else { return false }
        let mail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard mail.contains("@"), !password.isEmpty else { return false }
        if mode == 1 { return !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && password.count >= 6 }
        return true
    }

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color.joltsBG, Color.joltsAccent.opacity(0.12)], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()

            ScrollView {
                VStack(spacing: 24) {
                    VStack(spacing: 14) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 26, style: .continuous)
                                .fill(LinearGradient(colors: [Color(hex: "#7C5CFF"), Color(hex: "#4F8BFF")], startPoint: .topLeading, endPoint: .bottomTrailing))
                                .frame(width: 88, height: 88)
                                .shadow(color: Color.joltsAccent.opacity(0.35), radius: 18, x: 0, y: 8)
                            Image(systemName: "bolt.fill").font(.system(size: 40, weight: .bold)).foregroundStyle(.white)
                        }
                        .padding(.top, 36)

                        Text("jolts").font(.system(size: 42, weight: .heavy, design: .rounded))
                        Text("AI teammates you message like coworkers.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }

                    Picker("", selection: $mode) {
                        Text("Log in").tag(0)
                        Text("Sign up").tag(1)
                    }
                    .pickerStyle(.segmented)
                    .accessibilityLabel("Log in or sign up")
                    .onChange(of: mode) { _, _ in error = nil; info = nil }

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

                        if let error {
                            Label(error, systemImage: "exclamationmark.triangle.fill")
                                .font(.footnote.weight(.medium))
                                .foregroundStyle(Color(hex: "#D9485F"))
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.top, 2)
                        }
                        if let info {
                            Text(info).font(.footnote).foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .padding(16)
                    .cardSurface(radius: 24)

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
                            Text("Forgot password?").font(.footnote.weight(.semibold)).foregroundStyle(Color.joltsAccent)
                        }
                        .disabled(email.trimmingCharacters(in: .whitespaces).isEmpty || busy)
                    } else {
                        Text("By creating an account you accept the Terms and Privacy Policy.")
                            .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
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

    @ViewBuilder
    private func field(icon: String, placeholder: String, text: Binding<String>, field f: Field, secure: Bool = false) -> some View {
        HStack(spacing: 10) {
            Image(systemName: icon).font(.footnote.weight(.semibold)).foregroundStyle(.secondary).frame(width: 18)
            Group {
                if secure {
                    SecureField("", text: text, prompt: Text(placeholder).foregroundStyle(.secondary))
                        .textContentType(mode == 1 ? .newPassword : .password)
                } else {
                    TextField("", text: text, prompt: Text(placeholder).foregroundStyle(.secondary))
                }
            }
            .focused($focus, equals: f)
            .submitLabel(f == .password ? .go : .next)
            .onSubmit {
                if f == .password { focus = nil; Task { await submit() } }
                else { focus = mode == 1 && f == .name ? .email : .password }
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
            if mode == 0 { try await store.signIn(email: mail, password: password) }
            else { try await store.signUp(email: mail, name: name.trimmingCharacters(in: .whitespacesAndNewlines), password: password) }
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
