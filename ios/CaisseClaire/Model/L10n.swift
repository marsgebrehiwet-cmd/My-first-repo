import Foundation
import Observation

/// Four languages (fr default, lb, de, en) from Resources/strings.json — the same texts as the web app.
/// The language can change inside the app and is remembered on this phone and on the server profile.
@Observable
final class L10n {
    static let languages: [(code: String, name: String)] = [
        ("fr", "Français"), ("lb", "Lëtzebuergesch"), ("de", "Deutsch"), ("en", "English")
    ]

    var lang: String {
        didSet {
            UserDefaults.standard.set(lang, forKey: "cc-lang")
            rebuildFormatters()
        }
    }

    @ObservationIgnored private var table: [String: [String: String]] = [:]
    @ObservationIgnored private var money = NumberFormatter()
    @ObservationIgnored private var dayFormatter = DateFormatter()
    @ObservationIgnored private var monthFormatter = DateFormatter()

    private static let lbMonths = ["Januar", "Februar", "Mäerz", "Abrëll", "Mee", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"]
    private static let lbShort = ["Jan.", "Feb.", "Mäe.", "Abr.", "Mee", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."]

    init() {
        if let url = Bundle.main.url(forResource: "strings", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let t = try? JSONDecoder().decode([String: [String: String]].self, from: data) {
            table = t
        }
        let saved = UserDefaults.standard.string(forKey: "cc-lang") ?? "fr"
        lang = ["fr", "lb", "de", "en"].contains(saved) ? saved : "fr"
        rebuildFormatters()
    }

    func t(_ key: String, _ vars: [String: String] = [:]) -> String {
        var s = table[lang]?[key] ?? table["en"]?[key] ?? key
        for (k, v) in vars { s = s.replacingOccurrences(of: "{\(k)}", with: v) }
        return s
    }

    var locale: Locale {
        switch lang {
        case "en": return Locale(identifier: "en_GB")
        case "de", "lb": return Locale(identifier: "de_LU")
        default: return Locale(identifier: "fr_LU")
        }
    }

    private func rebuildFormatters() {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = "EUR"
        f.locale = locale
        money = f
        let d = DateFormatter(); d.locale = locale; d.setLocalizedDateFormatFromTemplate("d MMM")
        dayFormatter = d
        let m = DateFormatter(); m.locale = locale; m.setLocalizedDateFormatFromTemplate("LLLL yyyy")
        monthFormatter = m
    }

    func eur(_ n: Double) -> String {
        money.string(from: NSNumber(value: r2(n))) ?? String(format: "%.2f €", n)
    }

    /// "2026-12-01" → "1 déc." / "1. Dez."
    func day(_ iso: String?) -> String {
        guard let iso, let d = DateUtil.parse(iso) else { return "" }
        if lang == "lb" {
            let c = DateUtil.cal.dateComponents([.day, .month], from: d)
            return "\(c.day ?? 1). \(Self.lbShort[(c.month ?? 1) - 1])"
        }
        return dayFormatter.string(from: d)
    }

    /// "2026-12" → "décembre 2026"
    func month(_ ym: String) -> String {
        guard let d = DateUtil.parse(ym + "-15") else { return ym }
        if lang == "lb" {
            let c = DateUtil.cal.dateComponents([.month, .year], from: d)
            return "\(Self.lbMonths[(c.month ?? 1) - 1]) \(c.year ?? 2026)"
        }
        return monthFormatter.string(from: d)
    }

    func category(_ c: String?) -> String { t("cat_" + (Category(rawValue: c ?? "") ?? .other).rawValue) }
}

func r2(_ n: Double) -> Double { (n * 100).rounded() / 100 }

/// Parses "12,50", "12.50" or "12" typed on a French, German or English keyboard.
func parseAmount(_ s: String) -> Double? {
    let clean = s.replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "€", with: "").replacingOccurrences(of: ",", with: ".")
    guard let v = Double(clean), v.isFinite else { return nil }
    return r2(v)
}

func amountText(_ v: Double?) -> String {
    guard let v else { return "" }
    return String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",")
}

enum DateUtil {
    static let cal: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Luxembourg") ?? .current
        return c
    }()
    private static let iso: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = cal
        f.timeZone = cal.timeZone
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()
    static func parse(_ s: String) -> Date? { iso.date(from: String(s.prefix(10))) }
    static func string(_ d: Date) -> String { iso.string(from: d) }
    static var today: String { string(Date()) }
    static var thisMonth: String { String(today.prefix(7)) }
    static func days(_ a: String, _ b: String) -> Int {
        guard let x = parse(a), let y = parse(b) else { return 0 }
        return cal.dateComponents([.day], from: x, to: y).day ?? 0
    }
    /// Last n months, newest first, as "yyyy-MM".
    static func recentMonths(_ n: Int = 13) -> [String] {
        let start = parse(today) ?? Date()
        return (0..<n).compactMap { i in cal.date(byAdding: .month, value: -i, to: start).map { String(string($0).prefix(7)) } }
    }
}

/// Educator codes: initials or a code like ED-04, never a full name (GDPR).
enum Code {
    static func normalize(_ s: String) -> String {
        s.trimmingCharacters(in: .whitespaces).uppercased().replacingOccurrences(of: " ", with: "")
    }
    static func looksLikeName(_ raw: String) -> Bool {
        let r = raw.trimmingCharacters(in: .whitespaces)
        if r.range(of: "[A-Za-zÀ-ÿ]{2,}\\s+[A-Za-zÀ-ÿ]{2,}", options: .regularExpression) != nil { return true }
        return normalize(r).range(of: "^[A-Z0-9À-Ý._-]{1,8}$", options: .regularExpression) == nil
    }
}
