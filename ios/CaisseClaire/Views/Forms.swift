import SwiftUI
import PhotosUI

/// Shared frame for every form: title, Cancel, a primary button, an error line.
struct FormShell<Content: View>: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let title: String
    let ok: String
    var canSave = true
    let save: () async throws -> String?
    @ViewBuilder var content: Content
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                content
                if let error { Section { Text(error).foregroundStyle(Theme.red) } }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(model.t("cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(busy ? model.t("saving") : ok) {
                        Task {
                            busy = true; defer { busy = false }
                            do {
                                let problem = try await save()
                                if let problem { error = problem } else { dismiss() }
                            } catch {
                                self.error = model.message(for: error)
                            }
                        }
                    }
                    .bold().disabled(busy || !canSave)
                }
            }
        }
    }
}

struct TopUpForm: View {
    @Environment(AppModel.self) private var model
    @State private var date = DateUtil.today
    @State private var amount = ""
    @State private var note = ""
    var body: some View {
        FormShell(title: model.t("t_topup"), ok: model.t("ok_topup"), save: {
            guard let a = parseAmount(amount), a > 0 else { return model.t("e_amount_add") }
            try await model.addTopUp(date: date, amount: a, note: note)
            return nil
        }) {
            DayPicker(title: model.t("f_date"), iso: $date)
            MoneyField(title: model.t("f_added"), text: $amount)
            TextField(model.t("f_source_ph"), text: $note)
        }
    }
}

struct AdvanceForm: View {
    @Environment(AppModel.self) private var model
    @State private var date = DateUtil.today
    @State private var amount = ""
    @State private var code = ""
    @State private var cat = "food"
    @State private var activity = ""
    @State private var note = ""
    var body: some View {
        FormShell(title: model.t("t_adv"), ok: model.t("ok_adv"), save: {
            if code.trimmingCharacters(in: .whitespaces).isEmpty { return model.t("e_code") }
            if Code.looksLikeName(code) { return model.t("e_name") }
            guard let a = parseAmount(amount), a > 0 else { return model.t("e_given") }
            let bal = model.ledger.balance
            if a > bal { return model.t("e_nocash", ["amt": model.l.eur(bal)]) }
            if let cap = model.current?.cap, cap > 0, a > cap, note.nilIfEmpty == nil { return model.t("e_capnote", ["cap": model.l.eur(cap)]) }
            try await model.addAdvance(date: date, code: Code.normalize(code), cat: cat, activity: activity, given: a, note: note)
            return nil
        }) {
            Section {
                DayPicker(title: model.t("f_date"), iso: $date)
                MoneyField(title: model.t("f_given"), text: $amount)
                CodeField(code: $code)
                CategoryPicker(cat: $cat)
                TextField(model.t("f_act_ph"), text: $activity)
                TextField(model.t("f_note"), text: $note)
            } footer: { Text(model.t("adv_hint")) }
        }
    }
}

struct CategoryPicker: View {
    @Environment(AppModel.self) private var model
    @Binding var cat: String
    var body: some View {
        Picker(model.t("f_cat"), selection: $cat) {
            ForEach(Category.allCases) { c in Text(model.t("cat_" + c.rawValue)).tag(c.rawValue) }
        }
    }
}

/// Pick a receipt already in Receipts (not linked yet), the educator's first.
struct ReceiptPick: View {
    @Environment(AppModel.self) private var model
    let code: String
    @Binding var selected: Receipt?
    var body: some View {
        let open = model.ledger.liveReceipts.filter { $0.linkedTx == nil }
            .sorted { ($0.person == Code.normalize(code) ? 0 : 1, $1.uploadedAt ?? "") < ($1.person == Code.normalize(code) ? 0 : 1, $0.uploadedAt ?? "") }
        if !open.isEmpty {
            Picker(model.t("rec_pick"), selection: Binding(get: { selected?.id }, set: { id in selected = open.first { $0.id == id } })) {
                Text(model.t("none")).tag(UUID?.none)
                ForEach(open) { r in
                    Text([r.total.map { model.l.eur($0) } ?? model.t("rc_amount_q"), r.vendor ?? r.name ?? "", r.person ?? "", model.l.day(r.date)]
                        .filter { !$0.isEmpty }.joined(separator: " · ")).tag(Optional(r.id))
                }
            }
        }
    }
}

struct SettleForm: View {
    @Environment(AppModel.self) private var model
    let entry: Tx
    let preset: Receipt?
    @State private var date = DateUtil.today
    @State private var spent = ""
    @State private var change = ""
    @State private var receiptNo = ""
    @State private var note = ""
    @State private var receipt: Receipt?

    var body: some View {
        let given = entry.given ?? 0
        let sp = parseAmount(spent)
        let ch = parseAmount(change) ?? 0
        FormShell(title: model.t("t_settle"), ok: model.t("ok_settle"), save: {
            guard let sp, sp >= 0 else { return model.t("e_spent") }
            let gap = sp > given ? 0 : r2(given - sp - ch)
            if abs(gap) > 0.004 && note.nilIfEmpty == nil { return model.t("e_gapnote") }
            try await model.settle(entry, date: date, spent: sp, change: sp > given ? 0 : ch, note: note, receiptNo: receiptNo, receipt: receipt)
            return nil
        }) {
            Section {
                Text(model.t("set_info", ["who": entry.person ?? "?", "amt": model.l.eur(given), "d": model.l.day(entry.date), "act": entry.activity ?? model.t("act_default")]))
                DayPicker(title: model.t("f_retdate"), iso: $date)
                MoneyField(title: model.t("f_spent"), text: $spent)
                if (sp ?? 0) <= given { MoneyField(title: model.t("f_change"), text: $change) }
            }
            Section {
                if let sp {
                    if sp > given {
                        Text(model.t("set_more", ["amt": model.l.eur(sp - given), "who": entry.person ?? "?"])).foregroundStyle(Theme.red)
                    } else {
                        let gap = r2(given - sp - ch)
                        Text(model.t("set_exp", ["amt": model.l.eur(given - sp)]) + (abs(gap) < 0.005 ? model.t("set_ok") : gap > 0 ? model.t("set_missing", ["amt": model.l.eur(gap)]) : model.t("set_toomuch", ["amt": model.l.eur(-gap)])))
                            .foregroundStyle(abs(gap) < 0.005 ? Theme.ok : Theme.red).bold()
                    }
                } else {
                    Text(model.t("set_enter")).foregroundStyle(.secondary)
                }
            }
            Section {
                ReceiptPick(code: entry.person ?? "", selected: $receipt)
                TextField(model.t("rec_no"), text: $receiptNo)
                TextField(model.t("f_note_gap"), text: $note, axis: .vertical)
            }
        }
        .onAppear { if let p = preset { receipt = p; if let t = p.total { spent = amountText(t) }; receiptNo = p.receiptNo ?? "" } }
        .onChange(of: receipt) { _, r in if let t = r?.total, spent.isEmpty { spent = amountText(t) } }
    }
}

struct ReimburseForm: View {
    @Environment(AppModel.self) private var model
    let preset: Receipt?
    @State private var date = DateUtil.today
    @State private var amount = ""
    @State private var code = ""
    @State private var cat = "food"
    @State private var activity = ""
    @State private var receiptNo = ""
    @State private var note = ""
    @State private var receipt: Receipt?

    var body: some View {
        FormShell(title: model.t("t_reimb"), ok: model.t("ok_reimb"), save: {
            if code.trimmingCharacters(in: .whitespaces).isEmpty { return model.t("e_code") }
            if Code.looksLikeName(code) { return model.t("e_name") }
            guard let a = parseAmount(amount), a > 0 else { return model.t("e_amt_rec") }
            if receipt == nil && receiptNo.nilIfEmpty == nil && note.nilIfEmpty == nil { return model.t("e_norec") }
            try await model.addReimbursement(date: date, code: Code.normalize(code), cat: cat, activity: activity, amount: a,
                                             receiptNo: receiptNo, note: note, receipt: receipt)
            return nil
        }) {
            Section {
                DayPicker(title: model.t("f_date"), iso: $date)
                MoneyField(title: model.t("f_onrec"), text: $amount)
                CodeField(code: $code)
                CategoryPicker(cat: $cat)
                TextField(model.t("f_bought"), text: $activity)
            } footer: { Text(model.t("reimb_hint")) }
            Section {
                ReceiptPick(code: code, selected: $receipt)
                TextField(model.t("rec_no"), text: $receiptNo)
                TextField(model.t("f_note"), text: $note)
            }
        }
        .onAppear { if let p = preset { apply(p) } }
        .onChange(of: receipt) { _, r in if let r { apply(r) } }
    }

    private func apply(_ r: Receipt) {
        receipt = r
        if let t = r.total { amount = amountText(t) }
        if let d = r.date { date = d }
        if let n = r.receiptNo, receiptNo.isEmpty { receiptNo = n }
        if let p = r.person, code.isEmpty { code = p }
        if let v = r.vendor, activity.isEmpty { activity = v + ((r.items ?? []).isEmpty ? "" : ": " + (r.items ?? []).prefix(3).joined(separator: ", ")) }
    }
}

struct CountForm: View {
    @Environment(AppModel.self) private var model
    private let denoms: [Double] = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01]
    @State private var counts: [Int] = Array(repeating: 0, count: 12)
    @State private var typed = ""
    @State private var date = DateUtil.today
    @State private var adjust = false
    @State private var note = ""

    var body: some View {
        let expected = model.ledger.balance
        let fromCoins = r2(zip(denoms, counts).reduce(0) { $0 + $1.0 * Double($1.1) })
        let counted = parseAmount(typed) ?? (fromCoins > 0 ? fromCoins : nil)
        FormShell(title: model.t("t_count"), ok: model.t("ok_count"), save: {
            guard let c = counted, c >= 0 else { return model.t("e_counted") }
            if abs(c - expected) > 0.004 && note.nilIfEmpty == nil { return model.t("e_countnote") }
            try await model.addCount(date: date, counted: c, expected: expected, adjust: adjust && abs(c - expected) > 0.004, note: note)
            return nil
        }) {
            Section(model.t("count_hint")) {
                ForEach(denoms.indices, id: \.self) { i in
                    Stepper(value: $counts[i], in: 0...999) {
                        HStack {
                            Text(denoms[i] >= 1 ? "\(Int(denoms[i])) €" : "\(Int((denoms[i] * 100).rounded())) ct")
                            Spacer()
                            Text("× \(counts[i])").monospacedDigit().foregroundStyle(.secondary)
                        }
                    }
                }
            }
            Section {
                DayPicker(title: model.t("f_date"), iso: $date)
                MoneyField(title: model.t("f_counted"), text: $typed)
                if let c = counted {
                    let d = r2(c - expected)
                    Text(model.t("count_cmp", ["b": model.l.eur(expected), "c": model.l.eur(c)]) + (abs(d) < 0.005 ? model.t("count_match") : model.t(d < 0 ? "count_short" : "count_over", ["amt": model.l.eur(abs(d))])))
                        .foregroundStyle(abs(d) < 0.005 ? Theme.ok : Theme.red).bold()
                } else {
                    Text(model.t("count_book", ["amt": model.l.eur(expected)]))
                }
                Toggle(model.t("count_adj"), isOn: $adjust)
                TextField(model.t("f_note_count"), text: $note)
            }
        }
    }
}

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var stale = 7
    @State private var budget = ""
    @State private var cap = ""
    @State private var inviteEmail = ""
    @State private var inviteRole: Role = .contributor
    @State private var info: String?

    var body: some View {
        NavigationStack {
            Form {
                Section(model.t("f_lang")) { LanguagePicker() }
                if model.isAdmin {
                    Section(model.t("t_settings")) {
                        TextField(model.t("f_site"), text: $name)
                        Stepper("\(model.t("f_stale")): \(stale)", value: $stale, in: 1...90)
                        MoneyField(title: model.t("f_budget"), text: $budget)
                        MoneyField(title: model.t("f_cap"), text: $cap)
                        Button(model.t("ok_save")) {
                            Task {
                                do {
                                    try await model.saveSettings(name: name.nilIfEmpty ?? "Maison Relais", staleDays: stale,
                                                                 budget: parseAmount(budget) ?? 0, cap: parseAmount(cap) ?? 0)
                                    info = model.t("done")
                                } catch { info = model.message(for: error) }
                            }
                        }
                    }
                    Section(model.t("inv_t")) {
                        TextField(model.t("inv_email"), text: $inviteEmail).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                        Picker(model.t("inv_role"), selection: $inviteRole) {
                            ForEach(Role.allCases) { r in Text(model.t("role_" + r.rawValue)).tag(r) }
                        }
                        Button(model.t("inv_send")) {
                            Task {
                                let e = inviteEmail
                                do { try await model.invite(email: e, role: inviteRole); info = model.t("inv_done", ["e": e]); inviteEmail = "" }
                                catch { info = model.message(for: error) }
                            }
                        }
                        .disabled(!inviteEmail.contains("@"))
                    }
                    Section(model.t("members_h")) {
                        ForEach(model.members, id: \.userId) { m in
                            HStack { Text(m.userId == model.userId ? model.t("you") : String(m.userId.uuidString.prefix(8))); Spacer(); Tag(text: model.t("role_" + m.role.rawValue)) }
                        }
                        ForEach(model.invites.filter { $0.acceptedAt == nil }) { i in
                            HStack { Text(i.email).foregroundStyle(.secondary); Spacer(); Tag(text: model.t("role_" + i.role.rawValue), color: Theme.amber) }
                        }
                    }
                }
                if let info { Section { Text(info) } }
                Section(model.t("privacy_h")) { Text(model.t("privacy_txt")).font(.footnote) }
                Section {
                    Button(model.t("switch_st")) { dismiss(); model.leaveStructure() }
                    Button(model.t("signout"), role: .destructive) { dismiss(); Task { await model.signOut() } }
                } footer: {
                    Text(model.email + " · " + model.t("version", ["v": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"]))
                }
            }
            .navigationTitle(model.t("t_settings"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(model.t("close")) { dismiss() } } }
            .onAppear {
                if let s = model.current { name = s.name; stale = s.staleDays; budget = amountText(s.budget); cap = amountText(s.cap) }
            }
        }
    }
}
