import SwiftUI

// jolts is dark-first: a deep-space background, soft aurora glows and glass chrome.
// Liquid Glass is used on iOS 26+ for floating chrome only, with a solid fallback under
// Reduce Transparency or on older iOS.

extension Color {
    init(hex: String?) {
        var s = (hex ?? "#7C5CFF").trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }

    // Core palette
    static let ink = Color(hex: "06060B")
    static let card = Color(hex: "12121D")
    static let cardHi = Color(hex: "1C1C2B")
    static let violet = Color(hex: "7C5CFF")
    static let blue = Color(hex: "4F8BFF")
    static let aqua = Color(hex: "2ED3B7")
    static let amber = Color(hex: "FFB84D")
    static let rose = Color(hex: "FF5C8A")
    static let danger = Color(hex: "FF4D6D")

    // Names kept from the first build so every view shares one palette.
    static let joltsBG = Color.ink
    static let joltsCard = Color.card
    static let joltsField = Color(hex: "1D1D2E")
    static let joltsStroke = Color.white.opacity(0.09)
    static let joltsAccent = Color.violet
    static let joltsAccentSoft = Color.violet.opacity(0.20)

    static let accentGradient = LinearGradient(colors: [Color(hex: "8B6CFF"), Color(hex: "4F8BFF")], startPoint: .topLeading, endPoint: .bottomTrailing)
    static let warmGradient = LinearGradient(colors: [Color(hex: "FF7A59"), Color(hex: "FF5C8A")], startPoint: .topLeading, endPoint: .bottomTrailing)
    static let mintGradient = LinearGradient(colors: [Color(hex: "2ED3B7"), Color(hex: "4F8BFF")], startPoint: .topLeading, endPoint: .bottomTrailing)
}

/// Deep-space backdrop with two slow aurora glows. Used behind every screen.
struct AuroraBackground: View {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    var body: some View {
        ZStack {
            Color.ink.ignoresSafeArea()
            if !reduceTransparency {
                GeometryReader { geo in
                    ZStack {
                        Circle()
                            .fill(RadialGradient(colors: [Color.violet.opacity(0.42), Color.violet.opacity(0)], center: .center, startRadius: 0, endRadius: geo.size.width * 0.75))
                            .frame(width: geo.size.width * 1.5, height: geo.size.width * 1.5)
                            .offset(x: -geo.size.width * 0.45, y: -geo.size.height * 0.35)
                        Circle()
                            .fill(RadialGradient(colors: [Color.blue.opacity(0.30), Color.blue.opacity(0)], center: .center, startRadius: 0, endRadius: geo.size.width * 0.7))
                            .frame(width: geo.size.width * 1.4, height: geo.size.width * 1.4)
                            .offset(x: geo.size.width * 0.5, y: geo.size.height * 0.45)
                        Circle()
                            .fill(RadialGradient(colors: [Color.aqua.opacity(0.14), Color.aqua.opacity(0)], center: .center, startRadius: 0, endRadius: geo.size.width * 0.5))
                            .frame(width: geo.size.width, height: geo.size.width)
                            .offset(x: geo.size.width * 0.25, y: -geo.size.height * 0.12)
                    }
                    .blur(radius: 40)
                }
                .ignoresSafeArea()
            }
        }
    }
}

struct GlassChrome<S: Shape>: ViewModifier {
    var shape: S
    var interactive: Bool = false
    var tint: Color? = nil
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    func body(content: Content) -> some View {
        if reduceTransparency {
            content.background(shape.fill(Color.joltsCard)).overlay(shape.stroke(Color.joltsStroke, lineWidth: 1))
        } else {
            #if compiler(>=6.2)
            if #available(iOS 26.0, *) {
                content.glassEffect(glass, in: shape)
            } else {
                fallback(content)
            }
            #else
            fallback(content)
            #endif
        }
    }

    #if compiler(>=6.2)
    @available(iOS 26.0, *)
    private var glass: Glass {
        var g = Glass.regular
        if let tint { g = g.tint(tint.opacity(0.35)) }
        if interactive { g = g.interactive() }
        return g
    }
    #endif

    private func fallback(_ content: Content) -> some View {
        content.background(shape.fill(Color.card.opacity(0.72))).overlay(shape.stroke(Color.white.opacity(0.12), lineWidth: 1))
    }
}

extension View {
    /// Glass for floating controls (composer, chips, toolbars over content).
    func glassChrome<S: Shape>(_ shape: S = Capsule(), interactive: Bool = false, tint: Color? = nil) -> some View {
        modifier(GlassChrome(shape: shape, interactive: interactive, tint: tint))
    }

    /// Dark glass panel used for cards, roster rows and sheets.
    func glassCard(radius: CGFloat = 24, tint: Color? = nil) -> some View {
        modifier(GlassCard(radius: radius, tint: tint))
    }

    /// Solid card surface (kept for older call sites).
    func cardSurface(radius: CGFloat = 18) -> some View {
        glassCard(radius: radius)
    }
}

struct GlassCard: ViewModifier {
    var radius: CGFloat = 24
    var tint: Color? = nil

    func body(content: Content) -> some View {
        content
            .background(
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .fill(Color.card.opacity(0.82))
                    .overlay(
                        RoundedRectangle(cornerRadius: radius, style: .continuous)
                            .fill(tint?.opacity(0.12) ?? Color.clear)
                    )
                    .shadow(color: Color.black.opacity(0.40), radius: 20, x: 0, y: 12)
            )
            .overlay(
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .strokeBorder(
                        LinearGradient(colors: [Color.white.opacity(0.18), Color.white.opacity(0.03)], startPoint: .topLeading, endPoint: .bottomTrailing),
                        lineWidth: 1
                    )
            )
    }
}

/// Groups adjacent glass shapes so they blend/morph together on iOS 26.
struct GlassGroup<Content: View>: View {
    var spacing: CGFloat = 12
    @ViewBuilder var content: () -> Content
    var body: some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: spacing) { content() }
        } else {
            content()
        }
        #else
        content()
        #endif
    }
}

/// Full-width filled accent button used for the main action on each screen.
struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 15)
            .background(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: "8B6CFF"), Color(hex: "4F8BFF")], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .opacity(enabled ? (configuration.isPressed ? 0.82 : 1) : 0.35)
                    .shadow(color: Color.violet.opacity(enabled ? 0.35 : 0), radius: 16, x: 0, y: 8)
            )
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Quiet secondary button on glass.
struct GhostButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 15, weight: .semibold))
            .frame(maxWidth: .infinity)
            .padding(.vertical, 13)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.white.opacity(configuration.isPressed ? 0.14 : 0.07)))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.white.opacity(0.12), lineWidth: 1))
    }
}

/// Small rounded input field background shared by auth and detail screens.
struct FieldBackground: ViewModifier {
    var focused: Bool = false
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 14)
            .padding(.vertical, 13)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.joltsField.opacity(0.9)))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(focused ? Color.violet.opacity(0.85) : Color.white.opacity(0.08), lineWidth: 1))
    }
}

extension View {
    func fieldStyle(focused: Bool = false) -> some View { modifier(FieldBackground(focused: focused)) }

    /// Small tappable chip on glass (interactive on iOS 26).
    func glassButton(tint: Color) -> some View {
        self.font(.footnote.weight(.semibold))
            .padding(.horizontal, 12).padding(.vertical, 8)
            .buttonStyle(.plain)
            .glassChrome(Capsule(), interactive: true, tint: tint)
    }
}

/// Spring that collapses to no animation under Reduce Motion.
struct MotionAware {
    static func spring(_ reduce: Bool) -> Animation? { reduce ? nil : .spring(response: 0.38, dampingFraction: 0.82) }
}
