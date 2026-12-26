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

/// Change a jolt's avatar: character, colour, accent, accessory or a random mix.
struct AvatarPicker: View {
    var jolt: Jolt
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var spec: AvatarSpec
    @State private var busy = false

    init(jolt: Jolt) {
        self.jolt = jolt
        _spec = State(initialValue: jolt.avatar ?? AvatarSpec())
    }

    var body: some View {
        NavigationStack {
            ZStack {
                AuroraBackground()
                ScrollView {
                    VStack(spacing: 18) {
                        preview
                        characterGrid
                        swatches(title: "Colour", selection: Binding(get: { spec.color ?? "" }, set: { spec.color = $0 }))
                        swatches(title: "Accent", selection: Binding(get: { spec.accent ?? "" }, set: { spec.accent = $0 }))
                        accessoryRow
                        Button("Surprise me") {
                            withAnimation(.spring(response: 0.35, dampingFraction: 0.8)) { spec = AvatarSpec.random() }
                        }
                        .buttonStyle(GhostButtonStyle())
                        Text("Photo avatars are coming later on iOS.")
                            .font(.system(size: 11)).foregroundStyle(.white.opacity(0.35))
                    }
                    .padding(18)
                }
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
        .preferredColorScheme(.dark)
    }

    private var preview: some View {
        VStack(spacing: 10) {
            ZStack {
                Circle().fill(Color.violet.opacity(0.25)).frame(width: 150, height: 150).blur(radius: 22)
                AvatarView(spec: spec, size: 118, isMain: jolt.isMain ?? false)
            }
            Text(jolt.name).font(.system(size: 20, weight: .heavy, design: .rounded)).foregroundStyle(.white)
        }
        .padding(.top, 6)
    }

    private var characterGrid: some View {
        VStack(alignment: .leading, spacing: 10) {
            heading("Character")
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 4), spacing: 12) {
                ForEach(0..<AvatarSpec.characters.count, id: \.self) { i in
                    Button {
                        withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) { spec.character = i }
                    } label: {
                        VStack(spacing: 5) {
                            AvatarView(spec: withCharacter(i), size: 54)
                            Text(AvatarSpec.characters[i]).font(.system(size: 10, weight: .semibold)).foregroundStyle(.white.opacity(0.55))
                        }
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity)
                        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(spec.character == i ? Color.violet.opacity(0.24) : Color.white.opacity(0.05)))
                        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(spec.character == i ? Color.violet : Color.white.opacity(0.07), lineWidth: 1.5))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Character \(AvatarSpec.characters[i])")
                    .accessibilityAddTraits(spec.character == i ? .isSelected : [])
                }
            }
        }
    }

    private func swatches(title: String, selection: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            heading(title)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 6), spacing: 10) {
                ForEach(AvatarSpec.colors, id: \.self) { hex in
                    Button { selection.wrappedValue = hex } label: {
                        Circle().fill(Color(hex: hex)).frame(width: 34, height: 34)
                            .overlay(Circle().strokeBorder(Color.white.opacity(selection.wrappedValue == hex ? 0.95 : 0), lineWidth: 2))
                            .padding(2)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Colour \(hex)")
                    .accessibilityAddTraits(selection.wrappedValue == hex ? .isSelected : [])
                }
            }
        }
    }

    private var accessoryRow: some View {
        VStack(alignment: .leading, spacing: 10) {
            heading("Accessory")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(AvatarSpec.accessories, id: \.self) { a in
                        Button {
                            spec.accessory = a
                        } label: {
                            Text(a.capitalized)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle((spec.accessory ?? "none") == a ? Color.white : Color.white.opacity(0.55))
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(Capsule().fill((spec.accessory ?? "none") == a ? AnyShapeStyle(Color.accentGradient) : AnyShapeStyle(Color.white.opacity(0.06))))
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits((spec.accessory ?? "none") == a ? .isSelected : [])
                    }
                }
            }
        }
    }

    private func heading(_ s: String) -> some View {
        Text(s.uppercased()).font(.system(size: 11, weight: .bold)).tracking(0.8).foregroundStyle(.white.opacity(0.45))
    }

    private func withCharacter(_ i: Int) -> AvatarSpec {
        var s = spec
        s.character = i
        return s
    }
}
