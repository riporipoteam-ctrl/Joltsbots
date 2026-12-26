import SwiftUI

struct AuthView: View {
    @EnvironmentObject private var store: AppStore
    @State private var mode = 0 // 0 login, 1 signup
    @State private var email = ""
    @State private var name = ""
    @State private var password = ""
    @State private var invite = ""
    @State private var busy = false
    @State private var error: String?
    @State private var info: String?
    @State private var showServer = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    VStack(spacing: 8) {
                        Image(systemName: "bolt.fill").font(.system(size: 44)).foregroundStyle(.yellow)
                            .frame(width: 84, height: 84)
                            .glassChrome(Circle(), tint: .joltsAccent)
                        Text("jolts").font(.largeTitle.bold())
                        Text("AI teammates with their own browsers. Message them like coworkers.")
                            .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    }
                    .padding(.top, 30)

                    Picker("", selection: $mode) {
                        Text("Log in").tag(0)
                        Text("Sign up").tag(1)
                    }
                    .pickerStyle(.segmented)

                    VStack(spacing: 12) {
                        if mode == 1 {
                            TextField("Your name", text: $name).textContentType(.name)
                        }
                        TextField("Email", text: $email)
                            .textContentType(.emailAddress).keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                        SecureField("Password (8+ characters)", text: $password)
                            .textContentType(mode == 1 ? .newPassword : .password)
                        if mode == 1 {
                            TextField("Invite code (optional)", text: $invite)
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                        }
                    }
                    .textFieldStyle(.plain)
                    .padding(14)
                    .cardSurface()

                    if let error { Text(error).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center) }
                    if let info { Text(info).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center) }

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack { if busy { ProgressView() }; Text(mode == 0 ? "Log in" : "Create account").bold() }
                            .frame(maxWidth: .infinity).padding(.vertical, 6)
                    }
                    .prominentAction()
                    .disabled(busy || email.isEmpty || password.count < 8 || (mode == 1 && name.isEmpty))

                    if mode == 0 {
                        Button("Forgot password?") { Task { await forgot() } }.font(.footnote).disabled(email.isEmpty)
                    } else {
                        Text("By creating an account you accept the terms and privacy policy. No card or payment is ever required.")
                            .font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    }
                    if store.config?.signupsOpen == false && mode == 1 {
                        Text("Sign-ups are currently closed on this server.").font(.footnote).foregroundStyle(.orange)
                    }
                }
                .padding(20)
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showServer = true } label: { Image(systemName: "server.rack") }
                        .accessibilityLabel("Server address")
                }
            }
            .sheet(isPresented: $showServer) { ServerSheet().presentationDetents([.medium]) }
        }
    }

    private func submit() async {
        busy = true; error = nil; defer { busy = false }
        do {
            if mode == 0 { try await store.signIn(email: email, password: password) }
            else { try await store.signUp(email: email, name: name, password: password, invite: invite) }
        } catch { self.error = error.localizedDescription }
    }

    private func forgot() async {
        do { _ = try await store.api.forgot(email: email); info = "If that email has an account, reset instructions are on their way." }
        catch { self.error = error.localizedDescription }
    }
}

struct ServerSheet: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://…", text: $text).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                } header: { Text("Server") } footer: {
                    Text("The jolts backend this app talks to. Default: \(APIClient.defaultBaseURL)")
                }
                Button("Reset to default") { text = APIClient.defaultBaseURL }
            }
            .navigationTitle("Server").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Save") { store.setBaseURL(text); dismiss() } }
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
            .onAppear { text = store.baseURLString }
        }
    }
}

struct OnboardingView: View {
    @EnvironmentObject private var store: AppStore
    @State private var picks: [String] = ["researcher"]
    @State private var busy = false

    private var templates: [TemplateInfo] { (store.config?.templates ?? []).filter { $0.slug != "chief-of-staff" } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Your main jolt — Chief of Staff — is created for you. It splits big tasks, commands the team, and reports back.")
                        .foregroundStyle(.secondary)
                    Text("Pick one or two specialists").font(.headline)
                    ForEach(templates) { t in
                        Button { toggle(t.slug) } label: {
                            HStack(spacing: 12) {
                                AvatarView(spec: t.avatar, size: 48)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(t.name).font(.headline)
                                    Text(t.description).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                                }
                                Spacer()
                                Image(systemName: picks.contains(t.slug) ? "checkmark.circle.fill" : "circle")
                                    .foregroundStyle(picks.contains(t.slug) ? Color.joltsAccent : .secondary)
                            }
                            .padding(12).cardSurface()
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(picks.contains(t.slug) ? .isSelected : [])
                    }
                    if templates.isEmpty { Text("Loading templates…").foregroundStyle(.secondary) }
                }
                .padding()
            }
            .safeAreaInset(edge: .bottom) {
                Button {
                    Task { busy = true; await store.completeOnboarding(picks.first ?? "researcher", picks.dropFirst().first); busy = false }
                } label: {
                    Text(busy ? "Creating your team…" : "Create my team").bold().frame(maxWidth: .infinity).padding(.vertical, 6)
                }
                .prominentAction().disabled(busy || picks.isEmpty).padding()
            }
            .navigationTitle("Welcome")
            .task { if store.config == nil { await store.loadConfig() } }
        }
    }

    private func toggle(_ slug: String) {
        if let i = picks.firstIndex(of: slug) { picks.remove(at: i) }
        else { picks.append(slug); if picks.count > 2 { picks.removeFirst() } }
    }
}
