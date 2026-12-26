import SwiftUI

// Liquid Glass on iOS 26+ for floating chrome only. Falls back to .ultraThinMaterial on
// older iOS, and to a solid fill when Reduce Transparency is on. The `#if compiler`
// guard keeps the project compiling with an SDK older than iOS 26 (Swift < 6.2).

extension Color {
    init(hex: String?) {
        var s = (hex ?? "#7C5CFF").trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }
    static let joltsBG = Color(red: 0.05, green: 0.05, blue: 0.09)
    static let joltsCard = Color(red: 0.11, green: 0.11, blue: 0.17)
    static let joltsAccent = Color(hex: "#7C5CFF")
}

struct GlassChrome<S: Shape>: ViewModifier {
    var shape: S
    var interactive: Bool = false
    var tint: Color? = nil
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    func body(content: Content) -> some View {
        if reduceTransparency {
            content.background(shape.fill(Color.joltsCard)).overlay(shape.stroke(.white.opacity(0.12)))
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
        content.background(.ultraThinMaterial, in: shape).overlay(shape.stroke(.white.opacity(0.08)))
    }
}

extension View {
    /// Glass for floating controls (composer, effort picker, toolbars over content).
    func glassChrome<S: Shape>(_ shape: S = Capsule(), interactive: Bool = false, tint: Color? = nil) -> some View {
        modifier(GlassChrome(shape: shape, interactive: interactive, tint: tint))
    }
    /// Solid card surface for content (messages, lists) — content stays off the glass layer.
    func cardSurface(radius: CGFloat = 16) -> some View {
        background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(Color.joltsCard))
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

/// Prominent action button: native glass button style on iOS 26, bordered-prominent before.
struct ProminentButtonStyleModifier: ViewModifier {
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26.0, *), !reduceTransparency {
            content.buttonStyle(.glassProminent)
        } else {
            content.buttonStyle(.borderedProminent)
        }
        #else
        content.buttonStyle(.borderedProminent)
        #endif
    }
}

extension View {
    func prominentAction() -> some View { modifier(ProminentButtonStyleModifier()) }
}

/// Spring that collapses to no animation under Reduce Motion.
struct MotionAware {
    static func spring(_ reduce: Bool) -> Animation? { reduce ? nil : .spring(response: 0.38, dampingFraction: 0.82) }
}
