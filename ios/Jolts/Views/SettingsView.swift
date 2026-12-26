import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var store: AppStore
    @AppStorage("jolts.theme") private var themeRaw = AppTheme.system.rawValue
    @State private var keyDraft = ""
    @State private var keyMessage: String?
    @State private var showSignOutConfirm = false

    var body: some View {
        NavigationStack {
            List {
                if let me = store.me {
                    Section("Account") {
                        LabeledContent("Name", value: me.name)
                        LabeledContent("Email", value: me.email)
                    }
                }

                Section {
                    Picker("Appearance", selection: $themeRaw) {
                        ForEach(AppTheme.allCases) { t in Text(t.label).tag(t.rawValue) }
                    }
                    .pickerStyle(.segmented)
                } header: {
                    Text("Appearance")
                } footer: {
                    Text("System follows your device: a light phone shows the light look, a dark phone shows dark.")
                }

                Section {
                    if store.hasGeminiKey {
                        Label("Gemini key saved on this device", systemImage: "checkmark.seal.fill")
                            .foregroundStyle(Color(hex: "#1F9D6B"))
                        Button("Remove key", role: .destructive) {
                            store.saveGeminiKey("")
                            keyDraft = ""
                            keyMessage = nil
                        }
                    } else {
                        SecureField("Paste your Gemini API key", text: $keyDraft)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        Button("Save key") {
                            store.saveGeminiKey(keyDraft)
                            keyDraft = ""
                            keyMessage = "Key saved in the Keychain on this device."
                        }
                        .disabled(keyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                    if let keyMessage { Text(keyMessage).font(.footnote).foregroundStyle(.secondary) }
                    Link(destination: URL(string: "https://aistudio.google.com/apikey")!) {
                        Label("Get a free key in Google AI Studio", systemImage: "arrow.up.right.square")
                    }
                } header: {
                    Text("AI replies")
                } footer: {
                    Text("The app calls Gemini directly with your own key. The key stays in this iPhone's Keychain and is sent only to Google. Free keys have daily limits.")
                }

                Section {
                    Text("Your account and chats are stored in your own Firebase project (ripoai-dff5d). Messages you send in a chat are sent to Google Gemini to make the reply.")
                        .font(.footnote).foregroundStyle(.secondary)
                } header: {
                    Text("Your data")
                }

                Section {
                    Button("Sign out", role: .destructive) { showSignOutConfirm = true }
                }

                Section {
                    Text("jolts for iOS \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .navigationTitle("Settings")
            .confirmationDialog("Sign out of jolts?", isPresented: $showSignOutConfirm, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { store.signOut() }
                Button("Cancel", role: .cancel) {}
            }
        }
    }
}
