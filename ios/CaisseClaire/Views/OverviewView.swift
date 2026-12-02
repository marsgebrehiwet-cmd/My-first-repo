import SwiftUI

struct OverviewView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let lg = model.ledger, m = model.month
        let stats = lg.monthStats(m)
        let alerts = lg.alerts(month: m, today: DateUtil.today, l: model.l)
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    Header(ledger: lg, stats: stats)
                    if model.offlineSince != nil { Text(model.t("offline")).font(.footnote).padding(10).frame(maxWidth: .infinity).background(Theme.red.opacity(0.1), in: RoundedRectangle(cornerRadius: 10)) }
                    if lg.live.isEmpty && model.canWrite { Welcome() }
                    Card(title: model.t("h_attention")) {
                        if alerts.isEmpty {
                            Row(dot: Theme.ok) { Text(model.t("all_good")) }
                        } else {
                            ForEach(alerts) { a in
                                Row(dot: a.level == .red ? Theme.red : Theme.amber) {
                                    Text(a.text)
                                    Spacer(minLength: 8)
                                    if let x = a.tx { Button(model.t("view")) { model.sheet = .entry(x) }.buttonStyle(.bordered).controlSize(.small) }
                                    else if a.goReceipts { Button(model.t("open")) { model.tab = .receipts }.buttonStyle(.bordered).controlSize(.small) }
                                    else if a.goCount && model.canWrite { Button(model.t("open")) { model.sheet = .count }.buttonStyle(.bordered).controlSize(.small) }
                                }
                            }
                        }
                    }
                    Card(title: model.t("h_open")) {
                        if lg.openAdvances.isEmpty { Text(model.t("no_open")).foregroundStyle(.secondary) }
                        ForEach(lg.openAdvances) { x in
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(openTitle(x)).font(.headline)
                                    Text(model.t("open_line", ["amt": model.l.eur(x.given ?? 0), "d": model.l.day(x.date), "n": "\(DateUtil.days(x.date, DateUtil.today))"]))
                                        .font(.subheadline).foregroundStyle(.secondary)
                                }
                                Spacer()
                                if model.canWrite { Button(model.t("settle")) { model.sheet = .settle(x, nil) }.buttonStyle(.borderedProminent).controlSize(.small) }
                            }
                            .padding(.vertical, 4)
                        }
                    }
                    Card(title: model.t("h_cat", ["m": model.l.month(m)])) { Bars(values: stats.byCategory, label: { model.l.category($0) }) }
                    Card(title: model.t("h_bycode", ["m": model.l.month(m)])) { Bars(values: stats.byCode, label: { $0 }) }
                    Text(model.t("footer")).font(.footnote).foregroundStyle(.secondary)
                }
                .padding()
            }
            .refreshable { await model.refresh() }
            .navigationTitle(model.current?.name ?? "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { MonthMenu() }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { model.sheet = .settings } label: { Image(systemName: "gearshape") }.accessibilityLabel(model.t("a_settings"))
                }
            }
        }
    }
}

private func openTitle(_ x: Tx) -> String {
    let what = x.activity ?? x.note ?? ""
    return (x.person ?? "?") + (what.isEmpty ? "" : " · " + what)
}

struct MonthMenu: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        Menu {
            ForEach(DateUtil.recentMonths(), id: \.self) { m in
                Button(model.l.month(m)) { model.month = m }
            }
        } label: {
            Label(model.l.month(model.month), systemImage: "calendar").labelStyle(.titleAndIcon).font(.subheadline)
        }
    }
}

private struct Header: View {
    @Environment(AppModel.self) private var model
    let ledger: Ledger
    let stats: MonthStats

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                LogoMark()
                VStack(alignment: .leading, spacing: 0) {
                    Text("Caisse Claire · " + model.t("tagline")).font(.caption.bold()).opacity(0.9)
                    Text(model.current?.name ?? "").font(Theme.figure(24)).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(model.t("bal_label")).font(.subheadline).opacity(0.92)
                Text(model.l.eur(ledger.balance)).font(Theme.figure(52)).minimumScaleFactor(0.5).lineLimit(1)
                Text(model.t("bal_sub", ["n": "\(ledger.live.count)"])).font(.caption).opacity(0.92)
            }
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                Kpi(label: model.t("k_out"), value: model.l.eur(ledger.outWithEducators))
                Kpi(label: model.t("k_spent", ["m": model.l.month(model.month)]), value: model.l.eur(stats.spent),
                    progress: (model.current?.budget ?? 0) > 0 ? min(1, stats.spent / (model.current?.budget ?? 1)) : nil)
                Kpi(label: model.t("k_gap"), value: model.l.eur(stats.gap))
                Kpi(label: model.t("k_count"), value: countText)
            }
            if model.canWrite {
                VStack(spacing: 8) {
                    ScanButton()
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
                        Action(title: model.t("a_advance")) { model.sheet = .advance }
                        Action(title: model.t("a_reimb")) { model.sheet = .reimburse(nil) }
                        Action(title: model.t("a_topup")) { model.sheet = .topup }
                        Action(title: model.t("a_count")) { model.sheet = .count }
                    }
                }
            }
        }
        .foregroundStyle(.white)
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.red, in: RoundedRectangle(cornerRadius: 22))
    }

    private var countText: String {
        guard let c = ledger.lastCount else { return model.t("count_none") }
        let d = c.diff ?? 0
        return abs(d) < 0.005 ? model.t("count_ok") : (d < 0 ? "−" : "+") + model.l.eur(abs(d))
    }
}

private struct Kpi: View {
    let label: String
    let value: String
    var progress: Double? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).opacity(0.92).lineLimit(2, reservesSpace: true)
            Text(value).font(Theme.figure(22)).minimumScaleFactor(0.6).lineLimit(1)
            if let progress { ProgressView(value: progress).tint(.white) }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(.white.opacity(0.2)))
    }
}

private struct Action: View {
    let title: String
    let go: () -> Void
    var body: some View {
        Button(action: go) {
            Text(title).font(.subheadline.bold()).foregroundStyle(Theme.redDeep).frame(maxWidth: .infinity).padding(.vertical, 10)
        }
        .background(.white, in: RoundedRectangle(cornerRadius: 10))
    }
}

private struct Welcome: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            CashBox(face: true).frame(width: 52)
            VStack(alignment: .leading, spacing: 6) {
                Text(model.t("ob_t")).font(.headline)
                Text(model.t("ob_s")).font(.subheadline)
                ForEach(1...3, id: \.self) { i in Text("\(i). " + model.t("ob_\(i)")).font(.subheadline) }
            }
        }
        .padding().frame(maxWidth: .infinity, alignment: .leading)
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 16))
    }
}

struct Card<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.title3.bold())
            VStack(alignment: .leading, spacing: 6) { content }
                .padding().frame(maxWidth: .infinity, alignment: .leading)
                .background(.background.secondary, in: RoundedRectangle(cornerRadius: 14))
        }
    }
}

struct Row<Content: View>: View {
    let dot: Color
    @ViewBuilder var content: Content
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Circle().fill(dot).frame(width: 9, height: 9)
            content
        }
        .padding(.vertical, 4)
    }
}

struct Bars: View {
    @Environment(AppModel.self) private var model
    let values: [String: Double]
    let label: (String) -> String
    var body: some View {
        let rows = values.sorted { $0.value > $1.value }
        let top = max(1, rows.first?.value ?? 1)
        if rows.isEmpty { Text(model.t("no_spend")).foregroundStyle(.secondary) }
        ForEach(rows, id: \.key) { pair in
            let v = pair.value
            HStack(spacing: 10) {
                Text(label(pair.key)).font(.subheadline).frame(width: 110, alignment: .leading).lineLimit(2)
                GeometryReader { g in
                    Capsule().fill(Color.secondary.opacity(0.15))
                        .overlay(alignment: .leading) { Capsule().fill(Theme.red).frame(width: g.size.width * v / top) }
                }
                .frame(height: 12)
                Text(model.l.eur(v)).font(.subheadline.monospacedDigit()).frame(width: 84, alignment: .trailing)
            }
        }
    }
}
