import SwiftUI
import UIKit

// Light-first palette that follows the device appearance. The app defaults to the system
// setting: light on a light phone, dark on a dark phone. Liquid Glass is used on iOS 26+
// for floating chrome only, with a solid fallback under Reduce Transparency.

extension UIColor {
    convenience init(hex: Int, alpha: CGFloat = 1) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255,
                  green: CGFloat((hex >> 8) & 0xFF) / 255,
                  blue: CGFloat(hex & 0xFF) / 255,
                  alpha: alpha)
    }
}

extension Color {
    init(hex: String?) {
        var s = (hex ?? "#6C4CF5").trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("#") { s.removeFirst() }
        var v: UInt64 = 0
        Scanner(string: s).scanHexInt64(&v)
        self.init(red: Double((v >> 16) & 0xFF) / 255, green: Double((v >> 8) & 0xFF) / 255, blue: Double(v & 0xFF) / 255)
    }

    static func dynamic(light: UIColor, dark: UIColor) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? dark : light })
    }

    static let joltsBG = Color.dynamic(light: UIColor(hex: 0xF4F5FA), dark: UIColor(hex: 0x0B0B12))
    static let joltsCard = Color.dynamic(light: UIColor(hex: 0xFFFFFF), dark: UIColor(hex: 0x17171F))
    static let joltsField = Color.dynamic(light: UIColor(hex: 0xEEF0F6), dark: UIColor(hex: 0x22222E))
    static let joltsStroke = Color.dynamic(light: UIColor(hex: 0x000000, alpha: 0.08), dark: UIColor(hex: 0xFFFFFF, alpha: 0.10))
    static let joltsAccent = Color(hex: "#6C4CF5")
    static let joltsAccentSoft = Color.dynamic(light: UIColor(hex: 0xECE8FF), dark: UIColor(hex: 0x2A2350))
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
        content.background(.ultraThinMaterial, in: shape).overlay(shape.stroke(Color.joltsStroke, lineWidth: 1))
    }
}

extension View {
    /// Glass for floating controls (composer, chips, toolbars over content).
    func glassChrome<S: Shape>(_ shape: S = Capsule(), interactive: Bool = false, tint: Color? = nil) -> some View {
        modifier(GlassChrome(shape: shape, interactive: interactive, tint: tint))
    }

    /// Solid card surface for content: white card in light mode, soft dark card in dark mode.
    func cardSurface(radius: CGFloat = 18) -> some View {
        modifier(CardSurface(radius: radius))
    }
}

struct CardSurface: ViewModifier {
    var radius: CGFloat = 18
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        content
            .background(
                RoundedRectangle(cornerRadius: radius, style: .continuous)
                    .fill(Color.joltsCard)
                    .shadow(color: Color.black.opacity(scheme == .light ? 0.07 : 0.0), radius: 14, x: 0, y: 5)
            )
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Color.joltsStroke, lineWidth: 1))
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
            .font(.headline)
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 15)
            .background(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Color.joltsAccent.opacity(enabled ? (configuration.isPressed ? 0.82 : 1) : 0.4))
            )
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Small rounded input field background shared by the auth screen.
struct FieldBackground: ViewModifier {
    var focused: Bool = false
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 14)
            .padding(.vertical, 13)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.joltsField))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(focused ? Color.joltsAccent.opacity(0.7) : Color.joltsStroke, lineWidth: 1))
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
