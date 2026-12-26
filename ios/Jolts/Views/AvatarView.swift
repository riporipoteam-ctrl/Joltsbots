import SwiftUI
import PhotosUI
import UIKit

/// Original character faces drawn from the server's avatar spec (character index, colour,
/// accent, accessory), or the user's uploaded photo. Status animates the ring.
struct AvatarView: View {
    var spec: AvatarSpec?
    var size: CGFloat = 44
    var status: String? = nil
    var isMain: Bool = false
    @EnvironmentObject private var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false
    @State private var photo: UIImage?

    var body: some View {
        ZStack {
            if spec?.type == "photo" {
                Circle().fill(Color.joltsCard)
                if let photo { Image(uiImage: photo).resizable().scaledToFill().clipShape(Circle()) }
            } else {
                face
            }
            if let status, status != "idle" {
                Circle()
                    .stroke(statusColor(status), lineWidth: max(2, size * 0.06))
                    .scaleEffect(pulse && !reduceMotion && status == "working" ? 1.08 : 1)
                    .opacity(pulse && !reduceMotion && status == "working" ? 0.5 : 1)
            }
            if isMain {
                Image(systemName: "crown.fill")
                    .font(.system(size: size * 0.26, weight: .bold))
                    .foregroundStyle(.yellow)
                    .padding(size * 0.05)
                    .background(Circle().fill(Color.joltsBG))
                    .offset(x: size * 0.36, y: -size * 0.36)
                    .accessibilityLabel("Main jolt")
            }
        }
        .frame(width: size, height: size)
        .accessibilityElement(children: .combine)
        .task(id: spec?.fileId) { await loadPhoto() }
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { pulse = true }
        }
    }

    private var face: some View {
        let c = Color(hex: spec?.color)
        let accent = Color(hex: spec?.accent)
        let ch = (spec?.character ?? 0) % AvatarSpec.characters.count
        return ZStack {
            Circle().fill(LinearGradient(colors: [c, c.opacity(0.7)], startPoint: .topLeading, endPoint: .bottomTrailing))
            // eyes vary by character
            HStack(spacing: size * 0.16) {
                eye(ch); eye(ch)
            }
            .offset(y: -size * 0.04)
            mouth(ch).stroke(Color.black.opacity(0.75), style: StrokeStyle(lineWidth: size * 0.05, lineCap: .round))
                .frame(width: size * 0.26, height: size * 0.1)
                .offset(y: size * 0.17)
            Circle().fill(accent.opacity(0.55)).frame(width: size * 0.12).offset(x: -size * 0.24, y: size * 0.1)
            Circle().fill(accent.opacity(0.55)).frame(width: size * 0.12).offset(x: size * 0.24, y: size * 0.1)
            accessory(spec?.accessory ?? "none", accent: accent)
        }
    }

    @ViewBuilder private func eye(_ ch: Int) -> some View {
        switch ch % 4 {
        case 0: Circle().fill(.black.opacity(0.85)).frame(width: size * 0.12, height: size * 0.12)
        case 1: Capsule().fill(.black.opacity(0.85)).frame(width: size * 0.09, height: size * 0.16)
        case 2: RoundedRectangle(cornerRadius: size * 0.02).fill(.black.opacity(0.85)).frame(width: size * 0.13, height: size * 0.1)
        default: ZStack { Circle().fill(.white).frame(width: size * 0.17); Circle().fill(.black).frame(width: size * 0.08) }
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

    private func statusColor(_ s: String) -> Color {
        switch s {
        case "working": return .blue
        case "waiting": return .orange
        case "done": return .green
        case "blocked": return .red
        case "paused": return .gray
        default: return .clear
        }
    }

    private func loadPhoto() async {
        guard spec?.type == "photo", let fid = spec?.fileId else { photo = nil; return }
        if let d = try? await store.api.rawData("/api/files/\(fid)/raw") { photo = UIImage(data: d) }
    }
}

/// Change a jolt's avatar: library character, colour, accent, accessory, regenerate, or photo upload.
struct AvatarPicker: View {
    var jolt: Jolt
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var spec: AvatarSpec
    @State private var photoItem: PhotosPickerItem?
    @State private var busy = false
    @State private var error: String?

    init(jolt: Jolt) {
        self.jolt = jolt
        var s = jolt.avatar ?? AvatarSpec()
        if s.type == "photo" { s = AvatarSpec() }
        _spec = State(initialValue: s)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack { Spacer(); AvatarView(spec: spec, size: 120); Spacer() }.listRowBackground(Color.clear)
                }
                Section("Character") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 12) {
                        ForEach(0..<AvatarSpec.characters.count, id: \.self) { i in
                            Button { spec.character = i } label: {
                                VStack(spacing: 4) {
                                    AvatarView(spec: withCharacter(i), size: 52)
                                    Text(AvatarSpec.characters[i]).font(.caption2).foregroundStyle(.secondary)
                                }
                                .padding(4)
                                .background(RoundedRectangle(cornerRadius: 12).stroke(spec.character == i ? Color.joltsAccent : .clear, lineWidth: 2))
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
                    Button("Regenerate") { Task { await regenerate() } }
                    PhotosPicker(selection: $photoItem, matching: .images) { Label("Upload a photo", systemImage: "photo") }
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .navigationTitle("Avatar")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { Task { await save(spec) } }.disabled(busy) }
            }
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                Task { await upload(item) }
            }
        }
    }

    private func withCharacter(_ i: Int) -> AvatarSpec { var s = spec; s.character = i; return s }

    private func swatches(selection: Binding<String>) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 6), spacing: 10) {
            ForEach(AvatarSpec.colors, id: \.self) { hex in
                Circle().fill(Color(hex: hex)).frame(width: 32, height: 32)
                    .overlay(Circle().stroke(.white, lineWidth: selection.wrappedValue == hex ? 3 : 0))
                    .onTapGesture { selection.wrappedValue = hex }
                    .accessibilityLabel("Colour \(hex)")
                    .accessibilityAddTraits(.isButton)
            }
        }
    }

    private func save(_ s: AvatarSpec) async {
        busy = true; defer { busy = false }
        do { _ = try await store.api.updateAvatar(jolt.id, s); await store.refreshAll(); dismiss() }
        catch { self.error = error.localizedDescription }
    }

    private func regenerate() async {
        do { spec = try await store.api.regenerateAvatar(jolt.id).avatar; await store.refreshAll() }
        catch { self.error = error.localizedDescription }
    }

    private func upload(_ item: PhotosPickerItem) async {
        busy = true; defer { busy = false }
        guard let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) else {
            error = "Couldn't read that image."; return
        }
        // Downscale + JPEG so it fits the server's 8 MB upload cap.
        let maxSide: CGFloat = 512
        let scale = min(1, maxSide / max(img.size.width, img.size.height))
        let newSize = CGSize(width: img.size.width * scale, height: img.size.height * scale)
        let resized = UIGraphicsImageRenderer(size: newSize).image { _ in img.draw(in: CGRect(origin: .zero, size: newSize)) }
        guard let jpeg = resized.jpegData(compressionQuality: 0.85) else { return }
        do {
            let f = try await store.api.uploadFile(joltId: jolt.id, name: "avatar.jpg", mime: "image/jpeg", data: jpeg)
            var s = AvatarSpec(); s.type = "photo"; s.fileId = f.file.id
            _ = try await store.api.updateAvatar(jolt.id, s)
            await store.refreshAll()
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
