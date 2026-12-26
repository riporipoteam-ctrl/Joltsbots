import SwiftUI

/// Live state label for a jolt: idle, working, done or blocked.
struct StatusPill: View {
    var state: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pulse = false

    private var text: String {
        switch state {
        case "working": return "Working"
        case "done": return "Done"
        case "blocked": return "Blocked"
        default: return "Idle"
        }
    }

    private var color: Color {
        switch state {
        case "working": return Color.amber
        case "done": return Color.aqua
        case "blocked": return Color.rose
        default: return Color.white.opacity(0.55)
        }
    }

    private var symbol: String {
        switch state {
        case "working": return "bolt.fill"
        case "done": return "checkmark"
        case "blocked": return "exclamationmark"
        default: return "moon.fill"
        }
    }

    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: symbol).font(.system(size: 8, weight: .heavy))
            Text(text).font(.system(size: 11, weight: .semibold))
        }
        .foregroundStyle(color)
        .padding(.horizontal, 8).padding(.vertical, 4)
        .background(Capsule().fill(color.opacity(0.14)))
        .overlay(Capsule().strokeBorder(color.opacity(0.28), lineWidth: 1))
        .opacity(state == "working" && pulse ? 0.6 : 1)
        .onAppear {
            if state == "working" && !reduceMotion {
                withAnimation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true)) { pulse = true }
            }
        }
    }
}

/// Three softly pulsing dots shown while a jolt is thinking.
struct TypingDots: View {
    var color: Color = Color.white.opacity(0.85)
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var animating = false

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<3, id: \.self) { i in
                Circle()
                    .fill(color)
                    .frame(width: 6, height: 6)
                    .scaleEffect(animating ? 1.0 : 0.45)
                    .opacity(animating ? 1 : 0.4)
                    .animation(reduceMotion ? nil : .easeInOut(duration: 0.55).repeatForever(autoreverses: true).delay(Double(i) * 0.16), value: animating)
            }
        }
        .onAppear { animating = true }
    }
}

/// Small uppercase section header with an optional trailing caption.
struct SectionTitle: View {
    var title: String
    var detail: String? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
                .font(.system(size: 13, weight: .bold))
                .tracking(0.8)
                .foregroundStyle(.white.opacity(0.52))
                .textCase(.uppercase)
            Spacer(minLength: 8)
            if let detail {
                Text(detail).font(.system(size: 12, weight: .medium)).foregroundStyle(.white.opacity(0.36))
            }
        }
        .padding(.horizontal, 4)
    }
}

/// Model tier chip: S1 is the free tier, S2 is the invite/credit tier.
struct TierBadge: View {
    var tier: String
    var body: some View {
        let isS2 = tier == "s2"
        Text(isS2 ? "S2" : "S1")
            .font(.system(size: 10, weight: .heavy))
            .foregroundStyle(isS2 ? Color(hex: "1B0F3A") : Color.white.opacity(0.85))
            .padding(.horizontal, 7).padding(.vertical, 3)
            .background(Capsule().fill(isS2 ? AnyShapeStyle(Color.mintGradient) : AnyShapeStyle(Color.white.opacity(0.12))))
    }
}

/// Rounded statistics tile used on the Plan and detail screens.
struct StatTile: View {
    var title: String
    var value: String
    var tint: Color = .violet

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value).font(.system(size: 22, weight: .heavy, design: .rounded)).foregroundStyle(.white)
            Text(title).font(.system(size: 11, weight: .semibold)).foregroundStyle(.white.opacity(0.5)).lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(tint.opacity(0.14)))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(tint.opacity(0.28), lineWidth: 1))
    }
}
