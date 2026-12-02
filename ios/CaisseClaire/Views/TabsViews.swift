import SwiftUI
import PhotosUI

// MARK: - Receipts

struct ReceiptsView: View {
    @Environment(AppModel.self) private var model
    @State private var filter = "unlinked"
    @State private var picks: [PhotosPickerItem] = []
    @State private var status: String?
    @State private var who = ""

    var body: some View {
        let all = model.ledger.liveReceipts
        let shown = all.filter { filter == "all" || (filter == "linked") == ($0.linkedTx != nil) }
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(model.t("rc_intro")).foregroundStyle(.secondary)
                    if model.canWrite {
                        if DocumentScanner.isAvailable { ScanButton(big: true) }
                        PhotosPicker(selection: $picks, maxSelectionCount: 10, matching: .images) {
                            Label(model.t("pick_photo"), systemImage: "photo.on.rectangle").frame(maxWidth: .infinity).padding(.vertical, 8)
                        }
                        .buttonStyle(.bordered)
                        HStack {
                            Text(model.t("rc_who")).font(.subheadline)
                            TextField(model.t("rc_who_ph"), text: $who).textInputAutocapitalization(.characters).autocorrectionDisabled()
                                .textFieldStyle(.roundedBorder)
                        }
                        if let status { Text(status).font(.footnote).foregroundStyle(.secondary) }
                    } else {
                        Text(model.t("viewonly_up")).font(.footnote).foregroundStyle(.secondary)
                    }
                    Picker("", selection: $filter) {
                        Text(model.t("rc_f_un")).tag("unlinked")
                        Text(model.t("rc_f_li")).tag("linked")
                        Text(model.t("rc_f_all")).tag("all")
                    }
                    .pickerStyle(.segmented)
                    Text(model.t("rc_count", ["n": "\(all.count)", "u": "\(all.filter { $0.linkedTx == nil }.count)"])).font(.footnote).foregroundStyle(.secondary)
                    if shown.isEmpty {
                        Text(model.t(filter == "unlinked" ? "rc_empty_un" : "rc_empty")).foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(30)
                    }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                        ForEach(shown) { r in
                            Button { model.sheet = .receipt(r) } label: { ReceiptCard(receipt: r) }.buttonStyle(.plain)
                        }
                    }
                }
                .padding()
            }
            .refreshable { await model.refresh() }
            .navigationTitle(model.t("h_rc"))
            .onChange(of: picks) { _, items in
                guard !items.isEmpty else { return }
                Task { await importPhotos(items) }
            }
        }
    }

    private func importPhotos(_ items: [PhotosPickerItem]) async {
        var images: [UIImage] = []
        for (i, item) in items.enumerated() {
            status = model.t("up_progress", ["i": "\(i + 1)", "n": "\(items.count)"])
            if let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) { images.append(img) }
        }
        picks = []
        status = nil
        await model.handleScanned(images, person: Code.normalize(who))
    }
}

struct ReceiptCard: View {
    @Environment(AppModel.self) private var model
    let receipt: Receipt
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ReceiptImage(receipt: receipt).frame(height: 190).clipped()
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(receipt.total.map { model.l.eur($0) } ?? model.t("rc_amount_q")).font(.headline)
                    Spacer()
                    Tag(text: model.t(receipt.linkedTx == nil ? "rc_tolink" : "rc_linked"), color: receipt.linkedTx == nil ? Theme.amber : Theme.ok)
                }
                Text([receipt.vendor ?? receipt.name ?? model.t("t_rc"), model.l.day(receipt.date)].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                if let p = receipt.person { Text(p).font(.caption).foregroundStyle(.secondary) }
            }
            .padding(10)
        }
        .background(.background.secondary, in: RoundedRectangle(cornerRadius: 12))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}

struct ReceiptImage: View {
    @Environment(AppModel.self) private var model
    let receipt: Receipt
    var fit = false
    @State private var url: URL?
    var body: some View {
        ZStack {
            Color.secondary.opacity(0.12)
            if receipt.isImage, let url {
                AsyncImage(url: url) { img in
                    if fit { img.resizable().scaledToFit() } else { img.resizable().scaledToFill() }
                } placeholder: { ProgressView() }
            } else if !receipt.isImage {
                Image(systemName: "doc.richtext").font(.largeTitle).foregroundStyle(.secondary)
            } else {
                ProgressView()
            }
        }
        .task(id: receipt.storagePath) { url = await model.signedURL(receipt.storagePath) }
    }
}

// MARK: - Cash book

struct LedgerView: View {
    @Environment(AppModel.self) private var model
    @State private var type = ""
    @State private var code = ""
    @State private var query = ""
    @State private var allMonths = false

    var body: some View {
        let lg = model.ledger
        let rows = lg.events().filter { e in
            (allMonths || e.d.hasPrefix(model.month)) && (type.isEmpty || e.kind.rawValue == type) && (code.isEmpty || e.tx.person == code)
                && (query.isEmpty || [e.tx.activity, e.tx.receiptNo, e.tx.note, e.tx.person].compactMap { $0 }.joined(separator: " ").localizedCaseInsensitiveContains(query))
        }
        let out = rows.reduce(0) { $0 + $1.out }, inn = rows.reduce(0) { $0 + $1.inn }
        NavigationStack {
            List {
                Section {
                    Picker(model.t("th_mv"), selection: $type) {
                        Text(model.t("f_all_mv")).tag("")
                        Text(model.t("f_topup")).tag("topup")
                        Text(model.t("f_adv")).tag("adv")
                        Text(model.t("f_set")).tag("set")
                        Text(model.t("f_reimb")).tag("reimb")
                        Text(model.t("f_count")).tag("count")
                    }
                    Picker(model.t("th_who"), selection: $code) {
                        Text(model.t("f_everyone")).tag("")
                        ForEach(lg.codes, id: \.self) { Text($0).tag($0) }
                    }
                    Toggle(model.t("f_allmonths"), isOn: $allMonths)
                }
                Section {
                    ForEach(rows.reversed()) { e in
                        Button { model.sheet = .entry(e.tx) } label: { EventRow(e: e) }.buttonStyle(.plain)
                    }
                    if rows.isEmpty { Text(model.t("no_match")).foregroundStyle(.secondary) }
                } footer: {
                    Text(model.t("ledger_sum", ["n": "\(rows.count)", "o": model.l.eur(out), "i": model.l.eur(inn), "net": model.l.eur(inn - out)]))
                }
            }
            .searchable(text: $query, prompt: model.t("f_search"))
            .refreshable { await model.refresh() }
            .navigationTitle(model.t("h_ledger"))
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { MonthMenu() }
                ToolbarItem(placement: .topBarTrailing) {
                    if let url = model.csvFile(events: rows) {
                        ShareLink(item: url) { Label(model.t("csv"), systemImage: "square.and.arrow.up") }
                    }
                }
            }
        }
    }
}

struct EventRow: View {
    @Environment(AppModel.self) private var model
    let e: Event
    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 3) {
                Text("\(model.l.day(e.d)) · \(model.l.movement(e))").font(.subheadline.bold())
                let who = [e.tx.person, e.tx.activity ?? e.tx.note].compactMap { $0 }.joined(separator: " · ")
                if !who.isEmpty { Text(who).font(.subheadline).foregroundStyle(.secondary).lineLimit(1) }
                CheckTags(e: e)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 3) {
                if e.out > 0 { Text("−" + model.l.eur(e.out)).foregroundStyle(Theme.red) }
                if e.inn > 0 { Text("+" + model.l.eur(e.inn)).foregroundStyle(Theme.ok) }
                Text(model.l.eur(e.bal)).font(.caption.bold()).foregroundStyle(.secondary)
            }
            .font(.subheadline.monospacedDigit())
        }
        .padding(.vertical, 2)
    }
}

struct CheckTags: View {
    @Environment(AppModel.self) private var model
    let e: Event
    var body: some View {
        let x = e.tx
        HStack(spacing: 6) {
            switch e.kind {
            case .adv:
                Tag(text: model.t(x.status == "settled" ? "tag_settled" : "tag_open"), color: x.status == "settled" ? Theme.ok : Theme.amber)
            case .set:
                Tag(text: model.t(x.hasReceipt ? "tag_receipt" : "tag_norec"), color: x.hasReceipt ? Theme.ok : Theme.red)
                if (x.gap ?? 0) > 0.004 { Tag(text: model.t("tag_gap", ["amt": model.l.eur(x.gap ?? 0)]), color: Theme.red) }
                else if (x.reimb ?? 0) > 0 { Tag(text: model.t("tag_paidback", ["amt": model.l.eur(x.reimb ?? 0)])) }
            case .reimb:
                Tag(text: model.t(x.hasReceipt ? "tag_receipt" : "tag_norec"), color: x.hasReceipt ? Theme.ok : Theme.red)
            case .count:
                let d = x.diff ?? 0
                if abs(d) < 0.005 { Tag(text: model.t("tag_matched"), color: Theme.ok) }
                else { Tag(text: model.t(d < 0 ? "tag_short" : "tag_over", ["amt": model.l.eur(abs(d))]), color: Theme.red) }
            case .topup:
                EmptyView()
            }
        }
    }
}

// MARK: - Team

struct TeamView: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let rows = model.ledger.team(model.month)
        NavigationStack {
            List {
                if rows.isEmpty { Text(model.t("no_team")).foregroundStyle(.secondary) }
                ForEach(rows) { r in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(r.code).font(.headline)
                            Spacer()
                            if r.open > 0 { Tag(text: "\(model.t("th_openc")): \(r.open)", color: Theme.amber) }
                            if r.missing > 0 { Tag(text: "\(model.t("th_miss")): \(r.missing)", color: Theme.red) }
                        }
                        Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 2) {
                            line(model.t("th_adv"), r.advanced)
                            line(model.t("th_spent"), r.spent)
                            line(model.t("th_change"), r.changeReturned)
                            line(model.t("th_paid"), r.paidBack)
                            GridRow {
                                Text(model.t("th_gapc")).foregroundStyle(.secondary)
                                Text(model.l.eur(r.gap)).monospacedDigit().foregroundStyle(r.gap > 0.004 ? Theme.red : .primary).gridColumnAlignment(.trailing)
                            }
                        }
                        .font(.subheadline)
                    }
                    .padding(.vertical, 4)
                }
                Section {
                    Text(model.t("team_note")).font(.footnote)
                    Text(model.t("privacy_note")).font(.footnote)
                }
            }
            .refreshable { await model.refresh() }
            .navigationTitle(model.t("h_team", ["m": model.l.month(model.month)]))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { MonthMenu() } }
        }
    }

    private func line(_ label: String, _ v: Double) -> some View {
        GridRow {
            Text(label).foregroundStyle(.secondary)
            Text(model.l.eur(v)).monospacedDigit().gridColumnAlignment(.trailing)
        }
    }
}

// MARK: - Clara

struct ClaraView: View {
    @Environment(AppModel.self) private var model
    @State private var text = ""
    @State private var thinking = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 12) {
                            HStack(alignment: .top, spacing: 10) {
                                CashBox(face: true).frame(width: 44)
                                Text(model.t("as_intro")).font(.footnote).foregroundStyle(.secondary)
                            }
                            Bubble(text: model.t("as_hello"), mine: false)
                            ForEach(Array(model.clara.enumerated()), id: \.offset) { _, m in
                                Bubble(text: m.content, mine: m.role == "user")
                            }
                            if thinking { Bubble(text: model.t("as_thinking"), mine: false).opacity(0.6) }
                            if model.clara.isEmpty {
                                ForEach(1...5, id: \.self) { i in
                                    Button(model.t("chip\(i)")) { send(model.t("chip\(i)")) }
                                        .buttonStyle(.bordered).tint(Theme.red).font(.subheadline)
                                }
                            }
                            Color.clear.frame(height: 1).id("end")
                        }
                        .padding()
                    }
                    .onChange(of: model.clara.count) { _, _ in withAnimation { proxy.scrollTo("end") } }
                }
                HStack {
                    TextField(model.t("as_ph"), text: $text, axis: .vertical).lineLimit(1...4).textFieldStyle(.roundedBorder)
                    Button(model.t("send")) { send(text) }.buttonStyle(.borderedProminent).disabled(text.trimmingCharacters(in: .whitespaces).isEmpty || thinking)
                }
                .padding()
                .background(.bar)
            }
            .navigationTitle("Clara")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func send(_ q: String) {
        let q = q.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty, !thinking else { return }
        text = ""
        thinking = true
        Task { _ = await model.askClara(q); thinking = false }
    }
}

struct Bubble: View {
    let text: String
    let mine: Bool
    var body: some View {
        HStack {
            if mine { Spacer(minLength: 40) }
            Text(text.replacingOccurrences(of: "**", with: ""))
                .padding(12)
                .foregroundStyle(mine ? .white : .primary)
                .background(mine ? AnyShapeStyle(Theme.red) : AnyShapeStyle(.background.secondary), in: RoundedRectangle(cornerRadius: 16))
                .textSelection(.enabled)
            if !mine { Spacer(minLength: 40) }
        }
    }
}
