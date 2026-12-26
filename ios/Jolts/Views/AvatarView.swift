import SwiftUI

/// Original character faces drawn from the avatar spec (character index, colour, accent and
/// accessory). Everything is drawn on the device, so no server or image files are needed.
struct AvatarView: View {
    var spec: AvatarSpec?
    var size: CGFloat = 44
    var isMain: Bool = false

    var body: some View {
        ZStack {
            face
            if isMain {
                Image(systemName: "crown.fill")
                    .font(.system(size: size * 0.24, weight: .bold))
                    .foregroundStyle(Color(hex: "#F5B400"))
                    .padding(size * 0.06)
                    .background(Circle().fill(Color.joltsCard))
                    .offset(x: size * 0.36, y: -size * 0.36)
                    .accessibilityLabel("Main jolt")
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private var face: some View {
        let c = Color(hex: spec?.color)
        let accent = Color(hex: spec?.accent)
        let ch = ((spec?.character ?? 0) % AvatarSpec.characters.count + AvatarSpec.characters.count) % AvatarSpec.characters.count
        return ZStack {
            Circle().fill(LinearGradient(colors: [c, c.opacity(0.72)], startPoint: .topLeading, endPoint: .bottomTrailing))
            HStack(spacing: size * 0.16) {
                eye(ch); eye(ch)
            }
            .offset(y: -size * 0.04)
            mouth(ch).stroke(Color.black.opacity(0.75), style: StrokeStyle(lineWidth: size * 0.055, lineCap: .round))
                .frame(width: size * 0.26, height: size * 0.1)
                .offset(y: size * 0.17)
            Circle().fill(accent.opacity(0.6)).frame(width: size * 0.12).offset(x: -size * 0.24, y: size * 0.1)
            Circle().fill(accent.opacity(0.6)).frame(width: size * 0.12).offset(x: size * 0.24, y: size * 0.1)
            accessory(spec?.accessory ?? "none", accent: accent)
        }
    }

    @ViewBuilder private func eye(_ ch: Int) -> some View {
        switch ch % 4 {
        case 0: Circle().fill(.black.opacity(0.85)).frame(width: size * 0.12, height: size * 0.12)
        case 1: Capsule().fill(.black.opacity(0.85)).frame(width: size * 0.09, height: size * 0.16)
        case 2: RoundedRectangle(cornerRadius: size * 0.02).fill(.black.opacity(0.85)).frame(width: size * 0.13, height: size * 0.1)
        default:
            ZStack {
                Circle().fill(.white).frame(width: size * 0.17)
                Circle().fill(.black).frame(width: size * 0.08)
            }
        }
    }

    private func mouth(_ ch: Int) -> Path {
        Path { p in
            let w = size * 0.26, h = size * 0.1
            p.move(to: CGPoint(x: 0, y: 0))
            if ch % 3 == 1 { p.addLine(to: CGPoint(x: w, y: 0)) }
            else { p.addQuadCurve(to: CGPoint(x: w, y: 0), control: CGPoint(x: w / 2, y: ch % 3 == 0 ? h * 1.6 : -h)) }
        }
    }

    @ViewBuilder private func accessory(_ a: String, accent: Color) -> some View {
        let sym: String? = ["antenna": "antenna.radiowaves.left.and.right", "halo": "circle.dotted", "glasses": "eyeglasses",
                            "headphones": "headphones", "crown": "crown", "sparkle": "sparkles", "bow": "gift"][a]
        if let sym {
            Image(systemName: sym)
                .font(.system(size: size * 0.24, weight: .bold))
                .foregroundStyle(accent)
                .offset(y: a == "glasses" ? -size * 0.04 : -size * 0.42)
        }
    }
}

/// Change a jolt's avatar: character, colour, accent, accessory or random regenerate.
struct AvatarPicker: View {
    var jolt: Jolt
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var spec: AvatarSpec
    @State private var busy = false
    @State private var error: String?

    init(jolt: Jolt) {
        self.jolt = jolt
        _spec = State(initialValue: jolt.avatar ?? AvatarSpec())
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack { Spacer(); AvatarView(spec: spec, size: 110); Spacer() }
                        .listRowBackground(Color.clear)
                }
                Section("Character") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 12) {
                        ForEach(0..<AvatarSpec.characters.count, id: \.self) { i in
                            Button { spec.character = i } label: {
                                VStack(spacing: 4) {
                                    AvatarView(spec: withCharacter(i), size: 54)
                                    Text(AvatarSpec.characters[i]).font(.caption2).foregroundStyle(.secondary)
                                }
                                .padding(4)
                                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(spec.character == i ? Color.joltsAccent : .clear, lineWidth: 2))
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Character \(AvatarSpec.characters[i])")
                        }
                    }
                }
                Section("Colour") { swatches(selection: Binding(get: { spec.color ?? "" }, set: { spec.color = $0 })) }
                Section("Accent") { swatches(selection: Binding(get: { spec.accent ?? "" }, set: { spec.accent = $0 })) }
                Section("Accessory") {
                    Picker("Accessory", selection: Binding(get: { spec.accessory ?? "none" }, set: { spec.accessory = $0 })) {
                        ForEach(AvatarSpec.accessories, id: \.self) { Text($0.capitalized).tag($0) }
                    }
                }
                Section {
                    Button("Surprise me") { spec = AvatarSpec.random() }
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .navigationTitle("Avatar")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(busy ? "Saving…" : "Save") {
                        Task {
                            busy = true
                            var j = jolt
                            j.avatar = spec
                            await store.saveJolt(j)
                            busy = false
                            dismiss()
                        }
                    }.disabled(busy)
                }
            }
        }
    }

    private func withCharacter(_ i: Int) -> AvatarSpec {
        var s = spec
        s.character = i
        return s
    }

    private func swatches(selection: Binding<String>) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6), spacing: 10) {
            ForEach(AvatarSpec.colors, id: \.self) { hex in
                Button { selection.wrappedValue = hex } label: {
                    Circle().fill(Color(hex: hex)).frame(width: 32, height: 32)
                        .overlay(Circle().strokeBorder(Color.primary.opacity(selection.wrappedValue == hex ? 0.85 : 0), lineWidth: 2))
                        .padding(2)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Colour \(hex)")
                .accessibilityAddTraits(selection.wrappedValue == hex ? .isSelected : [])
            }
        }
    }
}
