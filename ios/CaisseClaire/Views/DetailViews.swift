import SwiftUI

struct EntryDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let entry: Tx
    @State private var reason = ""
    @State private var voiding = false
    @State private var error: String?

    var body: some View {
        let x = model.tx.first { $0.id == entry.id } ?? entry
        let rc = model.receipts.first { $0.id == x.receiptId }
        NavigationStack {
            Form {
                Section {
                    row("d_type", model.t("ty_" + x.type) + (x.isVoided ? model.t("d_voided") : ""))
                    row("d_date", model.l.day(x.date))
                    if let p = x.person { row("d_code", p) }
                    if let a = x.activity { row("d_act", a) }
                    if let c = x.cat { row("d_cat", model.l.category(c)) }
                    if x.type == "topup" || x.type == "reimburse" { row("d_amount", model.l.eur(x.amount ?? 0)) }
                    if x.type == "advance" {
                        row("d_given", model.l.eur(x.given ?? 0))
                        row("d_status", x.status == "settled" ? model.t("d_settled", ["d": model.l.day(x.settleDate)]) : model.t("d_open"))
                        if x.status == "settled" {
                            row("d_receipts", model.l.eur(x.spent ?? 0))
                            row("d_change", model.l.eur(x.changeReturned ?? 0))
                            if (x.reimb ?? 0) > 0 { row("d_paidback", model.l.eur(x.reimb ?? 0)) }
                            row("d_gap", model.l.eur(x.gap ?? 0))
                        }
                    }
                    if x.type == "count" {
                        row("d_book", model.l.eur(x.expected ?? 0))
                        row("d_counted", model.l.eur(x.counted ?? 0))
                        row("d_diff", model.l.eur(x.diff ?? 0))
                        row("d_adjusted", model.t(x.adjust == true ? "yes" : "no"))
                    }
                    if let n = x.receiptNo, !n.isEmpty { row("d_recno", n) }
                    if let n = x.note, !n.isEmpty { row("d_note", n) }
                    if let v = x.voidReason { row("d_void_reason", v) }
                }
                if let rc {
                    Section {
                        Button { model.sheet = .receipt(rc) } label: { ReceiptImage(receipt: rc, fit: true).frame(height: 260) }.buttonStyle(.plain)
                    }
                }
                if !x.isVoided && model.canWrite {
                    Section {
                        if x.isOpenAdvance { Button(model.t("settle_this")) { model.sheet = .settle(x, nil) }.bold() }
                        if voiding {
                            TextField(model.t("void_why"), text: $reason)
                            Button(model.t("void_ok"), role: .destructive) {
                                Task {
                                    guard let r = reason.nilIfEmpty else { error = model.t("void_need"); return }
                                    do { try await model.void(x, reason: r); dismiss() } catch { self.error = model.message(for: error) }
                                }
                            }
                        } else {
                            Button(model.t("void"), role: .destructive) { voiding = true }
                        }
                    }
                }
                if let error { Section { Text(error).foregroundStyle(Theme.red) } }
            }
            .navigationTitle(model.t("t_detail"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(model.t("close")) { dismiss() } } }
        }
    }

    private func row(_ key: String, _ value: String) -> some View {
        LabeledContent(model.t(key), value: value)
    }
}

struct ReceiptDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let receipt: Receipt
    @State private var r: Receipt
    @State private var total = ""
    @State private var link: UUID?
    @State private var status: String?
    @State private var busy = false

    init(receipt: Receipt) {
        self.receipt = receipt
        _r = State(initialValue: receipt)
        _total = State(initialValue: amountText(receipt.total))
        _link = State(initialValue: receipt.linkedTx)
    }

    var body: some View {
        var probe = r
        probe.total = parseAmount(total)
        let cands = model.ledger.candidates(for: probe)
        return NavigationStack {
            Form {
                Section { ReceiptImage(receipt: r, fit: true).frame(height: 300) }
                Section {
                    DayPicker(title: model.t("rc_date"), iso: Binding(get: { r.date ?? DateUtil.today }, set: { r.date = $0 }))
                    MoneyField(title: model.t("rc_total"), text: $total)
                    TextField(model.t("rc_shop"), text: Binding(get: { r.vendor ?? "" }, set: { r.vendor = $0 }))
                    TextField(model.t("rec_no"), text: Binding(get: { r.receiptNo ?? "" }, set: { r.receiptNo = $0 }))
                    TextField(model.t("f_code"), text: Binding(get: { r.person ?? "" }, set: { r.person = Code.normalize($0) }))
                        .textInputAutocapitalization(.characters)
                    if let items = r.items, !items.isEmpty { Text(model.t("rc_items", ["i": items.joined(separator: ", ")])).font(.footnote).foregroundStyle(.secondary) }
                }
                if r.isImage && model.canWrite {
                    Section {
                        Button(model.t(r.aiRead == true ? "rc_again" : "rc_read")) {
                            Task {
                                busy = true; status = model.t("ai_reading"); defer { busy = false }
                                let (u, msg) = await model.read(r, force: true)
                                r = u; total = amountText(u.total); status = msg
                            }
                        }
                        .disabled(busy)
                        if let status { Text(status).font(.footnote).foregroundStyle(.secondary) }
                    }
                }
                Section(model.t("rc_belongs")) {
                    Picker(model.t("rc_belongs"), selection: $link) {
                        Text(model.t("rc_notlinked")).tag(UUID?.none)
                        ForEach(cands) { c in
                            Text((c.score >= 4 ? "★ " : "") + model.l.entryLabel(c.tx)).tag(Optional(c.tx.id))
                        }
                        if let l = r.linkedTx, !cands.contains(where: { $0.tx.id == l }), let x = model.tx.first(where: { $0.id == l }) {
                            Text(model.l.entryLabel(x)).tag(Optional(l))
                        }
                    }
                    .pickerStyle(.navigationLink)
                    if r.linkedTx == nil && model.canWrite {
                        Button(model.t("rc_create")) { model.sheet = .reimburse(saved()) }
                    }
                }
                if r.linkedTx == nil && model.canWrite && (model.isAdmin || r.uploadedBy == model.userId) {
                    Section {
                        Button(model.t("rc_remove"), role: .destructive) {
                            Task { try? await model.remove(r); dismiss() }
                        }
                    }
                }
            }
            .navigationTitle(model.t("t_rc"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(model.t("close")) { dismiss() } }
                if model.canWrite {
                    ToolbarItem(placement: .confirmationAction) {
                        Button(model.t("rc_save")) {
                            Task {
                                busy = true; defer { busy = false }
                                do {
                                    let u = saved()
                                    try await model.saveReceipt(u)
                                    if let l = link, l != receipt.linkedTx, let x = model.tx.first(where: { $0.id == l }) { try await model.link(u, to: x) }
                                    else if link == nil, receipt.linkedTx != nil { try await model.unlink(u) }
                                    dismiss()
                                } catch { status = model.message(for: error) }
                            }
                        }
                        .bold().disabled(busy)
                    }
                }
            }
        }
    }

    private func saved() -> Receipt {
        var u = r
        u.total = parseAmount(total)
        return u
    }
}

/// After a scan: the photo, what was read, the best matching entry and one-tap actions.
struct ScanResultView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let receipt: Receipt
    let image: UIImage?
    @State private var r: Receipt
    @State private var status = ""
    @State private var reading = true
    @State private var linked = false

    init(receipt: Receipt, image: UIImage?) {
        self.receipt = receipt
        self.image = image
        _r = State(initialValue: receipt)
    }

    var body: some View {
        let best = model.ledger.candidates(for: r).first.flatMap { $0.score >= 4 ? $0.tx : nil }
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let image { Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 300).clipShape(RoundedRectangle(cornerRadius: 12)) }
                    if reading { HStack { ProgressView(); Text(model.t("scan_reading")) } }
                    if !status.isEmpty { Text(status).font(.footnote).foregroundStyle(.secondary) }
                    let read = [r.total.map { model.l.eur($0) }, r.vendor, r.date.map { model.l.day($0) }].compactMap { $0 }
                    if !read.isEmpty { Text(read.joined(separator: " · ")).font(.title3.bold()) }
                    if !reading {
                        if linked {
                            Label(model.t("scan_done"), systemImage: "checkmark.circle.fill").foregroundStyle(Theme.ok).font(.headline)
                        } else if let best {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(model.t("scan_best")).font(.headline)
                                Text(model.l.entryLabel(best))
                                if best.isOpenAdvance {
                                    Button(model.t("scan_settle")) { model.sheet = .settle(best, r) }.buttonStyle(.borderedProminent)
                                } else {
                                    Button(model.t("scan_link")) {
                                        Task { do { try await model.link(r, to: best); linked = true } catch { status = model.message(for: error) } }
                                    }
                                    .buttonStyle(.borderedProminent)
                                }
                            }
                            .padding().frame(maxWidth: .infinity, alignment: .leading)
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.ok, lineWidth: 2))
                        } else {
                            Text(model.t("scan_nomatch")).foregroundStyle(.secondary)
                        }
                        if !linked {
                            Button(model.t("scan_reimb")) { model.sheet = .reimburse(r) }.buttonStyle(.bordered)
                            Button(model.t("scan_more")) { model.sheet = .receipt(r) }.buttonStyle(.bordered)
                        }
                        Button(model.t(linked ? "close" : "scan_later")) { dismiss() }
                    }
                }
                .padding()
            }
            .navigationTitle(model.t("scan_t"))
            .navigationBarTitleDisplayMode(.inline)
            .task {
                let (u, msg) = await model.read(r, image: image)
                r = u; status = msg; reading = false
            }
        }
    }
}
