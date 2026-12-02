import Foundation

/// The cash-book rules, identical to the web app and to Clara's server function.
enum Kind: String { case topup, adv, set, reimb, count }

struct Event: Identifiable {
    let tx: Tx
    let kind: Kind
    let d: String
    let inn: Double
    let out: Double
    var bal: Double = 0
    var id: String { tx.id.uuidString + kind.rawValue }
}

struct MonthStats {
    var spent = 0.0
    var gap = 0.0
    var byCategory: [String: Double] = [:]
    var byCode: [String: Double] = [:]
}

struct TeamRow: Identifiable {
    let code: String
    var advanced = 0.0, spent = 0.0, changeReturned = 0.0, paidBack = 0.0, gap = 0.0
    var open = 0, missing = 0
    var id: String { code }
}

enum AlertLevel { case red, amber }

struct CashAlert: Identifiable {
    let id = UUID()
    let level: AlertLevel
    let text: String
    var tx: Tx? = nil
    var goReceipts = false
    var goCount = false
}

struct Candidate: Identifiable {
    let tx: Tx
    let score: Int
    var id: UUID { tx.id }
}

struct Ledger {
    var tx: [Tx]
    var receipts: [Receipt]
    var structure: Structure

    var live: [Tx] { tx.filter { !$0.isVoided } }
    var liveReceipts: [Receipt] { receipts.filter { $0.voided != true } }

    func events() -> [Event] {
        var ev: [Event] = []
        for x in live {
            switch x.type {
            case "topup": ev.append(Event(tx: x, kind: .topup, d: x.date, inn: x.amount ?? 0, out: 0))
            case "advance":
                ev.append(Event(tx: x, kind: .adv, d: x.date, inn: 0, out: x.given ?? 0))
                if x.status == "settled" {
                    ev.append(Event(tx: x, kind: .set, d: x.settleDate ?? x.date, inn: x.changeReturned ?? 0, out: x.reimb ?? 0))
                }
            case "reimburse": ev.append(Event(tx: x, kind: .reimb, d: x.date, inn: 0, out: x.amount ?? 0))
            case "count":
                let d = x.diff ?? 0, adj = x.adjust == true
                ev.append(Event(tx: x, kind: .count, d: x.date, inn: adj && d > 0 ? d : 0, out: adj && d < 0 ? -d : 0))
            default: break
            }
        }
        ev.sort { a, b in
            if a.d != b.d { return a.d < b.d }
            let ca = a.tx.createdAt ?? "", cb = b.tx.createdAt ?? ""
            if ca != cb { return ca < cb }
            return a.kind != .set && b.kind == .set
        }
        var bal = 0.0
        for i in ev.indices { bal = r2(bal + ev[i].inn - ev[i].out); ev[i].bal = bal }
        return ev
    }

    var balance: Double { events().last?.bal ?? 0 }
    var openAdvances: [Tx] { live.filter { $0.isOpenAdvance }.sorted { $0.date < $1.date } }
    var outWithEducators: Double { r2(openAdvances.reduce(0) { $0 + ($1.given ?? 0) }) }
    var lastCount: Tx? { live.filter { $0.type == "count" }.max { ($0.createdAt ?? "") < ($1.createdAt ?? "") } }
    var codes: [String] { Array(Set(live.compactMap { $0.person })).sorted() }

    func monthStats(_ m: String) -> MonthStats {
        var r = MonthStats()
        for x in live {
            if x.type == "advance", x.status == "settled", (x.settleDate ?? "").hasPrefix(m) {
                let s = x.spent ?? 0
                r.spent += s
                if (x.gap ?? 0) > 0.004 { r.gap += x.gap ?? 0 }
                r.byCategory[x.cat ?? "other", default: 0] += s
                r.byCode[x.person ?? "?", default: 0] += s
            }
            if x.type == "reimburse", x.date.hasPrefix(m) {
                let a = x.amount ?? 0
                r.spent += a
                r.byCategory[x.cat ?? "other", default: 0] += a
                r.byCode[x.person ?? "?", default: 0] += a
            }
        }
        r.spent = r2(r.spent); r.gap = r2(r.gap)
        return r
    }

    func team(_ m: String) -> [TeamRow] {
        var E: [String: TeamRow] = [:]
        func row(_ p: String) -> TeamRow { E[p] ?? TeamRow(code: p) }
        for x in live {
            let p = x.person ?? "?"
            if x.type == "advance" {
                var e = row(p)
                if x.date.hasPrefix(m) { e.advanced += x.given ?? 0 }
                if x.status != "settled" { e.open += 1 }
                if x.status == "settled", (x.settleDate ?? "").hasPrefix(m) {
                    e.spent += x.spent ?? 0; e.changeReturned += x.changeReturned ?? 0
                    e.paidBack += x.reimb ?? 0; e.gap += x.gap ?? 0
                    if (x.spent ?? 0) > 0, !x.hasReceipt { e.missing += 1 }
                }
                E[p] = e
            }
            if x.type == "reimburse", x.date.hasPrefix(m) {
                var e = row(p)
                e.spent += x.amount ?? 0; e.paidBack += x.amount ?? 0
                if !x.hasReceipt { e.missing += 1 }
                E[p] = e
            }
        }
        return E.values.sorted { $0.code < $1.code }
    }

    func alerts(month m: String, today: String, l: L10n) -> [CashAlert] {
        var A: [CashAlert] = []
        let act = { (x: Tx) -> String in (x.activity?.isEmpty == false ? x.activity! : l.t("act_default")) }
        for x in openAdvances {
            let a = DateUtil.days(x.date, today)
            if a >= structure.staleDays {
                A.append(CashAlert(level: .red, text: l.t("al_stale", ["who": x.person ?? "?", "amt": l.eur(x.given ?? 0), "n": "\(a)", "act": act(x)]), tx: x))
            }
        }
        for x in live {
            if x.type == "advance" {
                if structure.cap > 0, (x.given ?? 0) > structure.cap, (x.note ?? "").isEmpty {
                    A.append(CashAlert(level: .amber, text: l.t("al_cap", ["who": x.person ?? "?", "amt": l.eur(x.given ?? 0), "cap": l.eur(structure.cap)]), tx: x))
                }
                if x.status == "settled" {
                    let g = x.gap ?? 0
                    if g > 0.004 {
                        A.append(CashAlert(level: .red, text: l.t("al_gap", ["amt": l.eur(g), "who": x.person ?? "?", "act": act(x), "d": l.day(x.settleDate)]), tx: x))
                    } else if g < -0.004 {
                        A.append(CashAlert(level: .amber, text: l.t("al_over", ["who": x.person ?? "?", "amt": l.eur(-g), "act": act(x)]), tx: x))
                    }
                    if (x.spent ?? 0) > 0, !x.hasReceipt {
                        A.append(CashAlert(level: .amber, text: l.t("al_norec", ["who": x.person ?? "?", "amt": l.eur(x.spent ?? 0), "act": act(x)]), tx: x))
                    }
                }
            }
            if x.type == "reimburse", !x.hasReceipt {
                A.append(CashAlert(level: .amber, text: l.t("al_reimb_norec", ["amt": l.eur(x.amount ?? 0), "who": x.person ?? "?"]), tx: x))
            }
        }
        let un = liveReceipts.filter { $0.linkedTx == nil }.count
        if un > 0 { A.append(CashAlert(level: .amber, text: l.t("al_unlinked", ["n": "\(un)"]), goReceipts: true)) }
        if let c = lastCount, abs(c.diff ?? 0) > 0.004 {
            let d = c.diff ?? 0
            A.append(CashAlert(level: .red, text: l.t(d < 0 ? "al_count_short" : "al_count_over", ["d": l.day(c.date), "amt": l.eur(abs(d))]) + (c.adjust == true ? l.t("al_adj") : ""), tx: c))
        }
        if !live.isEmpty {
            if let c = lastCount {
                let a = DateUtil.days(c.date, today)
                if a > 30 { A.append(CashAlert(level: .amber, text: l.t("al_nocount", ["n": "\(a)"]), goCount: true)) }
            } else {
                A.append(CashAlert(level: .amber, text: l.t("al_nevercount"), goCount: true))
            }
        }
        let ms = monthStats(m)
        if structure.budget > 0, ms.spent > structure.budget {
            A.append(CashAlert(level: .red, text: l.t("al_budget", ["m": l.month(m), "amt": l.eur(ms.spent), "b": l.eur(structure.budget)])))
        }
        return A
    }

    /// Entries a receipt may belong to, best first. Score ≥ 4 means the amount matches.
    func candidates(for r: Receipt) -> [Candidate] {
        live.filter { $0.type == "advance" || $0.type == "reimburse" }.map { x -> Candidate in
            var s = 0
            let a = x.type == "reimburse" ? (x.amount ?? 0) : (x.status == "settled" ? (x.spent ?? 0) : (x.given ?? 0))
            if let t = r.total, abs(a - t) < 0.011 { s += 4 }
            if let p = r.person, !p.isEmpty, x.person == Code.normalize(p) { s += 2 }
            if !x.hasReceipt { s += 1 }
            if x.isOpenAdvance { s += 1 }
            if let d = r.date, abs(DateUtil.days(d, x.settleDate ?? x.date)) <= 3 { s += 1 }
            return Candidate(tx: x, score: s)
        }
        .sorted { $0.score != $1.score ? $0.score > $1.score : $0.tx.date > $1.tx.date }
        .prefix(60).map { $0 }
    }
}

extension L10n {
    func movement(_ e: Event) -> String {
        switch e.kind {
        case .topup: return t("mv_topup")
        case .adv: return t("mv_adv")
        case .set: return t("mv_set")
        case .reimb: return t("mv_reimb")
        case .count: return t(e.tx.adjust == true && (e.tx.diff ?? 0) != 0 ? "mv_countadj" : "mv_count")
        }
    }

    func entryLabel(_ x: Tx) -> String {
        let when = day(x.type == "advance" && x.status == "settled" ? x.settleDate : x.date)
        let what: String
        if x.type == "advance" {
            what = x.status == "settled" ? t("tl_adv_set", ["amt": eur(x.spent ?? 0)]) : t("tl_adv_open", ["amt": eur(x.given ?? 0)])
        } else {
            what = t("tl_reimb", ["amt": eur(x.amount ?? 0)])
        }
        return "\(when) · \(x.person ?? "?") · \(what) · \(x.activity ?? "")\(x.hasReceipt ? " ✓" : "")"
    }
}
