import Foundation
import Observation
import Supabase
import UIKit

enum Phase { case loading, notConfigured, signedOut, pickStructure, ready }

enum Sheet: Identifiable {
    case topup, advance, count, settings
    case settle(Tx, Receipt?)
    case reimburse(Receipt?)
    case entry(Tx)
    case receipt(Receipt)
    case scanResult(Receipt, UIImage?)

    var id: String {
        switch self {
        case .topup: return "topup"
        case .advance: return "advance"
        case .count: return "count"
        case .settings: return "settings"
        case .settle(let x, _): return "settle-\(x.id)"
        case .reimburse(let r): return "reimb-\(r?.id.uuidString ?? "")"
        case .entry(let x): return "entry-\(x.id)"
        case .receipt(let r): return "rc-\(r.id)"
        case .scanResult(let r, _): return "scan-\(r.id)"
        }
    }
}

enum AppTab: Hashable { case overview, receipts, ledger, team, clara }

@MainActor
@Observable
final class AppModel {
    let l = L10n()
    let client = SupabaseClient(
        supabaseURL: URL(string: Config.supabaseURL) ?? URL(string: "https://invalid.supabase.co")!,
        supabaseKey: Config.supabaseAnonKey)

    var phase: Phase = .loading
    var userId: UUID?
    var email: String = ""
    var structures: [Structure] = []
    var roles: [UUID: Role] = [:]
    var current: Structure?
    var tx: [Tx] = []
    var receipts: [Receipt] = []
    var members: [Member] = []
    var invites: [Invite] = []
    var month: String = DateUtil.thisMonth
    var offlineSince: Date?
    var banner: String?
    var sheet: Sheet?
    var tab: AppTab = .overview
    var showScanner = false
    var clara: [ClaraMessage] = []

    @ObservationIgnored private var signedURLs: [String: URL] = [:]

    func t(_ k: String, _ v: [String: String] = [:]) -> String { l.t(k, v) }

    var ledger: Ledger {
        Ledger(tx: tx, receipts: receipts, structure: current ?? Structure(id: UUID(), name: "", staleDays: 7, budget: 600, cap: 150))
    }
    var role: Role? { current.flatMap { roles[$0.id] } }
    var canWrite: Bool { role == .admin || role == .contributor }
    var isAdmin: Bool { role == .admin }

    // MARK: - start & sign-in

    func start() async {
        guard Config.isConfigured else { phase = .notConfigured; return }
        let existing = try? await client.auth.session
        if let s = existing {
            userId = s.user.id
            email = s.user.email ?? ""
            await afterLogin()
        } else {
            phase = .signedOut
        }
    }

    func sendCode(to address: String) async throws {
        try await client.auth.signInWithOTP(email: address.trimmingCharacters(in: .whitespaces).lowercased())
    }

    func verify(address: String, code: String) async throws {
        let res = try await client.auth.verifyOTP(email: address.trimmingCharacters(in: .whitespaces).lowercased(),
                                                  token: code.trimmingCharacters(in: .whitespaces), type: .email)
        userId = res.user.id
        email = res.user.email ?? address
        await afterLogin()
    }

    private func afterLogin() async {
        try? await client.rpc("accept_invites", params: [String: String]()).execute()
        await loadProfile()
        await loadStructures()
        let last = UserDefaults.standard.string(forKey: "cc-structure").flatMap(UUID.init(uuidString:))
        if let s = structures.first(where: { $0.id == last }) ?? (structures.count == 1 ? structures.first : nil) {
            await select(s)
        } else {
            phase = .pickStructure
        }
    }

    func signOut() async {
        try? await client.auth.signOut()
        UserDefaults.standard.removeObject(forKey: "cc-structure")
        current = nil; tx = []; receipts = []; structures = []; roles = [:]; clara = []; signedURLs = [:]
        phase = .signedOut
    }

    private func loadProfile() async {
        struct P: Decodable { var lang: String }
        let p: [P]? = try? await client.from("profiles").select("lang").execute().value
        if let lang = p?.first?.lang,
           UserDefaults.standard.string(forKey: "cc-lang") == nil {
            l.lang = lang
        }
    }

    func setLanguage(_ code: String) async {
        l.lang = code
        guard let uid = userId else { return }
        struct Up: Encodable { var user_id: UUID; var lang: String }
        try? await client.from("profiles").upsert(Up(user_id: uid, lang: code)).execute()
    }

    // MARK: - structures

    func loadStructures() async {
        guard let uid = userId else { return }
        do {
            structures = try await client.from("structures").select().order("name").execute().value
            let mine: [Member] = try await client.from("members").select().eq("user_id", value: uid.uuidString).execute().value
            roles = Dictionary(uniqueKeysWithValues: mine.map { ($0.structureId, $0.role) })
        } catch {
            banner = t("offline")
        }
    }

    func createStructure(named name: String) async throws {
        let id: UUID = try await client.rpc("create_structure", params: NameParam(p_name: name)).execute().value
        await loadStructures()
        if let s = structures.first(where: { $0.id == id }) { await select(s) }
    }

    func select(_ s: Structure) async {
        current = s
        UserDefaults.standard.set(s.id.uuidString, forKey: "cc-structure")
        loadSnapshot()
        phase = .ready
        await refresh()
    }

    func leaveStructure() {
        current = nil
        UserDefaults.standard.removeObject(forKey: "cc-structure")
        phase = .pickStructure
    }

    // MARK: - data

    func refresh() async {
        guard phase == .ready, let s = current else { return }
        do {
            let newTx: [Tx] = try await client.from("transactions").select().eq("structure_id", value: s.id.uuidString)
                .order("created_at", ascending: true).limit(5000).execute().value
            let newRc: [Receipt] = try await client.from("receipts").select().eq("structure_id", value: s.id.uuidString)
                .order("uploaded_at", ascending: false).limit(5000).execute().value
            let st: [Structure] = try await client.from("structures").select().eq("id", value: s.id.uuidString).execute().value
            tx = newTx; receipts = newRc
            if let fresh = st.first { current = fresh }
            offlineSince = nil
            saveSnapshot()
            if isAdmin { await loadPeople() }
        } catch {
            offlineSince = offlineSince ?? Date()
        }
    }

    func loadPeople() async {
        guard let s = current else { return }
        let m: [Member]? = try? await client.from("members").select().eq("structure_id", value: s.id.uuidString).execute().value
        let i: [Invite]? = try? await client.from("invites").select("id,email,role,accepted_at").eq("structure_id", value: s.id.uuidString).order("created_at").execute().value
        members = m ?? []
        invites = i ?? []
    }

    private var snapshotURL: URL? {
        guard let s = current else { return nil }
        return FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("book-\(s.id.uuidString).json")
    }
    private func saveSnapshot() {
        guard let url = snapshotURL, let data = try? JSONEncoder().encode(Snapshot(tx: tx, receipts: receipts, savedAt: Date())) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtection])
    }
    private func loadSnapshot() {
        guard let url = snapshotURL, let data = try? Data(contentsOf: url), let s = try? JSONDecoder().decode(Snapshot.self, from: data) else {
            tx = []; receipts = []; return
        }
        tx = s.tx; receipts = s.receipts
    }

    // MARK: - writing the book (the server checks every rule again)

    private func insert(_ n: NewTx) async throws {
        try await client.from("transactions").insert(n).execute()
        await refresh()
    }

    func addTopUp(date: String, amount: Double, note: String) async throws {
        guard let s = current else { return }
        try await insert(NewTx(structure_id: s.id, type: "topup", date: date, amount: amount, note: note.nilIfEmpty))
    }

    func addAdvance(date: String, code: String, cat: String, activity: String, given: Double, note: String) async throws {
        guard let s = current else { return }
        try await insert(NewTx(structure_id: s.id, type: "advance", date: date, person: code, activity: activity.nilIfEmpty,
                               cat: cat, given: given, status: "open", note: note.nilIfEmpty))
    }

    func settle(_ x: Tx, date: String, spent: Double, change: Double, note: String, receiptNo: String, receipt: Receipt?) async throws {
        try await client.from("transactions").update(SettlePatch(settle_date: date, spent: spent, change_returned: change, note: note.nilIfEmpty))
            .eq("id", value: x.id.uuidString).execute()
        if let r = receipt {
            try await client.rpc("link_receipt", params: LinkParams(p_receipt: r.id, p_tx: x.id)).execute()
        } else if !receiptNo.isEmpty {
            try await client.from("transactions").update(ReceiptNoPatch(receipt_no: receiptNo)).eq("id", value: x.id.uuidString).execute()
        }
        await refresh()
    }

    func addReimbursement(date: String, code: String, cat: String, activity: String, amount: Double, receiptNo: String, note: String, receipt: Receipt?) async throws {
        guard let s = current else { return }
        let id = UUID()
        struct NewTxWithId: Encodable { var id: UUID; var base: NewTx
            func encode(to encoder: Encoder) throws {
                try base.encode(to: encoder)
                var c = encoder.container(keyedBy: K.self); try c.encode(id, forKey: .id)
            }
            enum K: String, CodingKey { case id }
        }
        let n = NewTx(structure_id: s.id, type: "reimburse", date: date, person: code, activity: activity.nilIfEmpty,
                      cat: cat, amount: amount, receipt_no: receiptNo.nilIfEmpty, note: note.nilIfEmpty)
        try await client.from("transactions").insert(NewTxWithId(id: id, base: n)).execute()
        if let r = receipt { try await client.rpc("link_receipt", params: LinkParams(p_receipt: r.id, p_tx: id)).execute() }
        await refresh()
    }

    func addCount(date: String, counted: Double, expected: Double, adjust: Bool, note: String) async throws {
        guard let s = current else { return }
        try await insert(NewTx(structure_id: s.id, type: "count", date: date, counted: counted, expected: expected,
                               diff: r2(counted - expected), adjust: adjust, note: note.nilIfEmpty))
    }

    func void(_ x: Tx, reason: String) async throws {
        try await client.from("transactions").update(VoidPatch(void_reason: reason)).eq("id", value: x.id.uuidString).execute()
        await refresh()
    }

    func saveSettings(name: String, staleDays: Int, budget: Double, cap: Double) async throws {
        guard let s = current else { return }
        try await client.from("structures").update(SettingsPatch(name: name, stale_days: staleDays, budget: budget, cap: cap))
            .eq("id", value: s.id.uuidString).execute()
        await refresh()
        await loadStructures()
    }

    func invite(email address: String, role: Role) async throws {
        guard let s = current else { return }
        try await client.from("invites").insert(NewInvite(structure_id: s.id, email: address.trimmingCharacters(in: .whitespaces).lowercased(), role: role)).execute()
        await loadPeople()
    }

    // MARK: - receipts

    /// Uploads a photo (resized JPEG) or PDF to <structure>/<id>.jpg|pdf and creates its row.
    func uploadReceipt(data: Data, contentType: String, name: String, person: String) async throws -> Receipt {
        guard let s = current else { throw CCError.noStructure }
        let id = UUID()
        let ext = contentType == "application/pdf" ? "pdf" : (contentType == "image/png" ? "png" : "jpg")
        let path = "\(s.id.uuidString.lowercased())/\(id.uuidString.lowercased()).\(ext)"
        _ = try await client.storage.from("receipts").upload(path, data: data, options: FileOptions(contentType: contentType))
        let row = NewReceipt(id: id, structure_id: s.id, storage_path: path, content_type: contentType, name: String(name.prefix(120)),
                             person: person.isEmpty ? nil : Code.normalize(person))
        try await client.from("receipts").insert(row).execute()
        let r = Receipt(id: id, structureId: s.id, storagePath: path, contentType: contentType, name: row.name, person: row.person,
                        date: nil, total: nil, vendor: nil, receiptNo: nil, items: [], aiRead: false, linkedTx: nil, voided: false,
                        uploadedBy: userId, uploadedAt: nil)
        receipts.insert(r, at: 0)
        return r
    }

    func uploadImage(_ image: UIImage, person: String) async throws -> Receipt {
        guard let data = ImageTools.jpeg(image) else { throw CCError.badImage }
        return try await uploadReceipt(data: data, contentType: "image/jpeg", name: "photo.jpg", person: person)
    }

    /// Reads a receipt on the server with Claude; falls back to on-device reading when AI is not available.
    func read(_ r: Receipt, image: UIImage? = nil, force: Bool = false) async -> (Receipt, String) {
        do {
            let ai: AIRead = try await client.functions.invoke("read-receipt", options: FunctionInvokeOptions(body: ReadReceiptRequest(receipt_id: r.id, force: force)))
            var u = r
            u.total = ai.total; u.date = ai.date; u.vendor = ai.vendor; u.receiptNo = ai.receipt_no; u.items = ai.items; u.aiRead = true
            replace(u)
            return (u, u.total != nil ? t("ai_found", ["amt": l.eur(u.total ?? 0)]) : t("ai_nototal"))
        } catch {
            if let image, let total = await OnDeviceOCR.readTotal(image) {
                var u = r
                u.total = total
                try? await client.from("receipts").update(ReceiptPatch(date: u.date, total: total, vendor: u.vendor, receipt_no: u.receiptNo, person: u.person))
                    .eq("id", value: r.id.uuidString).execute()
                replace(u)
                return (u, t("ocr_found", ["amt": l.eur(total)]))
            }
            return (r, t("ai_na"))
        }
    }

    func saveReceipt(_ r: Receipt) async throws {
        try await client.from("receipts").update(ReceiptPatch(date: r.date, total: r.total, vendor: r.vendor?.nilIfEmpty, receipt_no: r.receiptNo?.nilIfEmpty, person: r.person?.nilIfEmpty))
            .eq("id", value: r.id.uuidString).execute()
        replace(r)
    }

    func link(_ r: Receipt, to x: Tx) async throws {
        try await client.rpc("link_receipt", params: LinkParams(p_receipt: r.id, p_tx: x.id)).execute()
        await refresh()
    }

    func unlink(_ r: Receipt) async throws {
        try await client.rpc("unlink_receipt", params: UnlinkParams(p_receipt: r.id)).execute()
        await refresh()
    }

    func remove(_ r: Receipt) async throws {
        try await client.from("receipts").update(ReceiptVoidPatch()).eq("id", value: r.id.uuidString).execute()
        await refresh()
    }

    private func replace(_ r: Receipt) {
        if let i = receipts.firstIndex(where: { $0.id == r.id }) { receipts[i] = r }
    }

    func signedURL(_ path: String) async -> URL? {
        if let u = signedURLs[path] { return u }
        guard let u = try? await client.storage.from("receipts").createSignedURL(path: path, expiresIn: 3600) else { return nil }
        signedURLs[path] = u
        return u
    }

    /// Scanned pages → one receipt each; the first one opens its result.
    func handleScanned(_ images: [UIImage], person: String = "") async {
        guard !images.isEmpty else { return }
        var first: (Receipt, UIImage)?
        for img in images {
            do {
                let r = try await uploadImage(img, person: person)
                if first == nil { first = (r, img) }
            } catch {
                banner = t("up_fail"); break
            }
        }
        if let f = first { sheet = .scanResult(f.0, f.1) }
        if images.count > 1 { banner = t("up_done", ["n": "\(images.count)", "r": ""]) }
    }

    // MARK: - Clara

    func askClara(_ question: String) async -> String {
        guard let s = current else { return t("as_na") }
        clara.append(ClaraMessage(role: "user", content: question))
        do {
            let reply: ClaraReply = try await client.functions.invoke("ask-clara", options: FunctionInvokeOptions(
                body: ClaraRequest(structure_id: s.id, lang: l.lang, today: DateUtil.today, messages: Array(clara.suffix(12)))))
            let text = reply.text ?? (reply.error == "rate_limited" ? t("as_rate") : t("as_err"))
            clara.append(ClaraMessage(role: "assistant", content: text))
            return text
        } catch {
            clara.removeLast()
            return t("as_err")
        }
    }

    // MARK: - CSV for the accountant

    func csvFile(events: [Event]) -> URL? {
        let q = { (s: String?) -> String in "\"" + (s ?? "").replacingOccurrences(of: "\"", with: "\"\"") + "\"" }
        let n = { (d: Double) -> String in String(format: "%.2f", d).replacingOccurrences(of: ".", with: ",") }
        var lines = [[t("th_date"), t("th_mv"), t("th_who"), t("th_act"), t("f_cat"), t("th_out"), t("th_in"), t("th_bal"), t("rec_no"), t("th_gapc"), t("d_note")].map(q).joined(separator: ";")]
        for e in events {
            lines.append([e.d, l.movement(e), e.tx.person, e.tx.activity, e.tx.cat.map { l.category($0) }, n(e.out), n(e.inn), n(e.bal),
                          e.tx.receiptNo, e.kind == .set ? n(e.tx.gap ?? 0) : "", e.tx.note].map(q).joined(separator: ";"))
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("caisse-\(month).csv")
        do { try lines.joined(separator: "\n").write(to: url, atomically: true, encoding: .utf8); return url } catch { return nil }
    }

    func message(for error: Error) -> String {
        let s = String(describing: error)
        if s.contains("gap_needs_note") { return t("e_gapnote") }
        if s.contains("count_needs_note") { return t("e_countnote") }
        if s.contains("person_check") { return t("e_name") }
        if s.contains("row-level security") || s.contains("42501") { return t("err_perm") }
        return t("err_save")
    }
}

enum CCError: Error { case noStructure, badImage }

extension String {
    var nilIfEmpty: String? {
        let s = trimmingCharacters(in: .whitespacesAndNewlines)
        return s.isEmpty ? nil : s
    }
}
