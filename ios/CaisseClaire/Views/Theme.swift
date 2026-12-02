import SwiftUI

enum Theme {
    static let red = Color(red: 200 / 255, green: 16 / 255, blue: 46 / 255)          // #c8102e
    static let redDeep = Color(red: 142 / 255, green: 12 / 255, blue: 32 / 255)      // #8e0c20
    static let coin = Color(red: 1, green: 210 / 255, blue: 94 / 255)                // #ffd25e
    static let coinEdge = Color(red: 224 / 255, green: 168 / 255, blue: 0)
    static let ok = Color(red: 29 / 255, green: 122 / 255, blue: 76 / 255)           // #1d7a4c
    static let amber = Color(red: 163 / 255, green: 83 / 255, blue: 0)               // #a35300

    static func figure(_ size: CGFloat) -> Font { .system(size: size, weight: .heavy, design: .rounded) }
}

/// The cash box with a coin dropping into its slot. With a face it is Clara.
struct CashBox: View {
    var face = false
    var body: some View {
        Canvas { ctx, size in
            let s = min(size.width, size.height) / 64
            func r(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect { CGRect(x: x * s, y: y * s, width: w * s, height: h * s) }
            ctx.fill(Path(ellipseIn: r(25, 3, 14, 14)), with: .color(Theme.coin))
            ctx.stroke(Path(ellipseIn: r(25, 3, 14, 14)), with: .color(Theme.coinEdge), lineWidth: 2 * s)
            ctx.fill(Path(roundedRect: r(6, 18, 52, 40), cornerRadius: 11 * s), with: .color(Theme.red))
            ctx.fill(Path(roundedRect: r(6, 18, 52, 11), cornerRadius: 5.5 * s), with: .color(Theme.redDeep))
            ctx.fill(Path(roundedRect: r(24, 21.5, 16, 3.4), cornerRadius: 1.7 * s), with: .color(Theme.coin))
            if face {
                for x in [23.0, 41.0] {
                    ctx.fill(Path(ellipseIn: r(x - 3.6, 36.4, 7.2, 7.2)), with: .color(.white))
                    ctx.fill(Path(ellipseIn: r(x - 0.9, 39, 3.4, 3.4)), with: .color(Color(white: 0.1)))
                }
                var smile = Path()
                smile.move(to: CGPoint(x: 25 * s, y: 48 * s))
                smile.addQuadCurve(to: CGPoint(x: 39 * s, y: 48 * s), control: CGPoint(x: 32 * s, y: 53 * s))
                ctx.stroke(smile, with: .color(.white), style: StrokeStyle(lineWidth: 2.6 * s, lineCap: .round))
                for x in [15.5, 48.5] {
                    ctx.fill(Path(ellipseIn: r(x - 2.8, 44.2, 5.6, 5.6)), with: .color(Color(red: 1, green: 0.54, blue: 0.58).opacity(0.75)))
                }
            } else {
                let euro = ctx.resolve(Text("€").font(.system(size: 22 * s, weight: .heavy, design: .rounded)).foregroundStyle(.white))
                ctx.draw(euro, at: CGPoint(x: 32 * s, y: 43 * s))
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

struct LogoMark: View {
    var body: some View {
        CashBox()
            .padding(5)
            .background(RoundedRectangle(cornerRadius: 11).fill(.white))
            .frame(width: 44, height: 44)
    }
}

struct Tag: View {
    let text: String
    var color: Color = .secondary
    var body: some View {
        Text(text).font(.caption.weight(.semibold)).padding(.horizontal, 8).padding(.vertical, 2)
            .foregroundStyle(color).background(Capsule().fill(color.opacity(0.12)))
    }
}

struct MoneyField: View {
    let title: String
    @Binding var text: String
    var body: some View {
        LabeledContent(title) {
            TextField("0,00", text: $text).keyboardType(.decimalPad).multilineTextAlignment(.trailing).monospacedDigit()
        }
    }
}

/// yyyy-MM-dd string ⇄ DatePicker
struct DayPicker: View {
    let title: String
    @Binding var iso: String
    var body: some View {
        DatePicker(title, selection: Binding(
            get: { DateUtil.parse(iso) ?? Date() },
            set: { iso = DateUtil.string($0) }), displayedComponents: .date)
    }
}

struct CodeField: View {
    @Environment(AppModel.self) private var model
    @Binding var code: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(model.t("f_code"), text: $code)
                .textInputAutocapitalization(.characters).autocorrectionDisabled()
                .onChange(of: code) { _, v in if v.count > 12 { code = String(v.prefix(12)) } }
            Text(model.t("f_code_hint")).font(.caption).foregroundStyle(.secondary)
            let known = model.ledger.codes.filter { code.isEmpty || $0.hasPrefix(Code.normalize(code)) }.prefix(8)
            if !known.isEmpty && !known.contains(Code.normalize(code)) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack { ForEach(Array(known), id: \.self) { c in Button(c) { code = c }.buttonStyle(.bordered).controlSize(.small) } }
                }
            }
        }
    }
}
