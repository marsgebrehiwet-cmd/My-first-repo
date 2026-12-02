import Foundation

enum Role: String, Codable, CaseIterable, Identifiable {
    case admin, contributor, viewer
    var id: String { rawValue }
}

struct Structure: Codable, Identifiable, Hashable {
    let id: UUID
    var name: String
    var staleDays: Int
    var budget: Double
    var cap: Double

    enum CodingKeys: String, CodingKey {
        case id, name, budget, cap
        case staleDays = "stale_days"
    }
}

struct Member: Codable, Hashable {
    let structureId: UUID
    let userId: UUID
    var role: Role

    enum CodingKeys: String, CodingKey {
        case role
        case structureId = "structure_id"
        case userId = "user_id"
    }
}

struct Invite: Codable, Identifiable, Hashable {
    let id: UUID
    let email: String
    let role: Role
    let acceptedAt: String?

    enum CodingKeys: String, CodingKey {
        case id, email, role
        case acceptedAt = "accepted_at"
    }
}

/// One line of the cash book. type: topup, advance, reimburse, count.
struct Tx: Codable, Identifiable, Hashable {
    let id: UUID
    var structureId: UUID
    var type: String
    var date: String
    var person: String?
    var activity: String?
    var cat: String?
    var amount: Double?
    var given: Double?
    var status: String?
    var settleDate: String?
    var spent: Double?
    var changeReturned: Double?
    var reimb: Double?
    var gap: Double?
    var counted: Double?
    var expected: Double?
    var diff: Double?
    var adjust: Bool?
    var receiptNo: String?
    var receiptId: UUID?
    var note: String?
    var voided: Bool?
    var voidReason: String?
    var createdBy: UUID?
    var createdAt: String?
    var settledBy: UUID?

    enum CodingKeys: String, CodingKey {
        case id, type, date, person, activity, cat, amount, given, status, spent, reimb, gap, counted, expected, diff, adjust, note, voided
        case structureId = "structure_id"
        case settleDate = "settle_date"
        case changeReturned = "change_returned"
        case receiptNo = "receipt_no"
        case receiptId = "receipt_id"
        case voidReason = "void_reason"
        case createdBy = "created_by"
        case createdAt = "created_at"
        case settledBy = "settled_by"
    }

    var isOpenAdvance: Bool { type == "advance" && status != "settled" }
    var isVoided: Bool { voided == true }
    var hasReceipt: Bool { receiptId != nil || !(receiptNo ?? "").isEmpty }
}

struct Receipt: Codable, Identifiable, Hashable {
    let id: UUID
    var structureId: UUID
    var storagePath: String
    var contentType: String
    var name: String?
    var person: String?
    var date: String?
    var total: Double?
    var vendor: String?
    var receiptNo: String?
    var items: [String]?
    var aiRead: Bool?
    var linkedTx: UUID?
    var voided: Bool?
    var uploadedBy: UUID?
    var uploadedAt: String?

    enum CodingKeys: String, CodingKey {
        case id, name, person, date, total, vendor, items, voided
        case structureId = "structure_id"
        case storagePath = "storage_path"
        case contentType = "content_type"
        case receiptNo = "receipt_no"
        case aiRead = "ai_read"
        case linkedTx = "linked_tx"
        case uploadedBy = "uploaded_by"
        case uploadedAt = "uploaded_at"
    }

    var isImage: Bool { contentType.hasPrefix("image/") }
}

// MARK: - write payloads (nil fields are left out, so server defaults apply)

struct NewTx: Encodable {
    var structure_id: UUID
    var type: String
    var date: String
    var person: String? = nil
    var activity: String? = nil
    var cat: String? = nil
    var amount: Double? = nil
    var given: Double? = nil
    var status: String? = nil
    var counted: Double? = nil
    var expected: Double? = nil
    var diff: Double? = nil
    var adjust: Bool? = nil
    var receipt_no: String? = nil
    var note: String? = nil
}

struct SettlePatch: Encodable {
    var status = "settled"
    var settle_date: String
    var spent: Double
    var change_returned: Double
    var note: String?
}

struct VoidPatch: Encodable {
    var voided = true
    var void_reason: String
}

struct ReceiptNoPatch: Encodable { var receipt_no: String }

struct NewReceipt: Encodable {
    var id: UUID
    var structure_id: UUID
    var storage_path: String
    var content_type: String
    var name: String?
    var person: String?
}

struct ReceiptPatch: Encodable {
    var date: String?
    var total: Double?
    var vendor: String?
    var receipt_no: String?
    var person: String?

    // Send explicit nulls so a cleared field is really cleared.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: K.self)
        try c.encode(date, forKey: .date)
        try c.encode(total, forKey: .total)
        try c.encode(vendor, forKey: .vendor)
        try c.encode(receipt_no, forKey: .receipt_no)
        try c.encode(person, forKey: .person)
    }
    enum K: String, CodingKey { case date, total, vendor, receipt_no, person }
}

struct ReceiptVoidPatch: Encodable { var voided = true }

struct SettingsPatch: Encodable {
    var name: String
    var stale_days: Int
    var budget: Double
    var cap: Double
}

struct NewInvite: Encodable {
    var structure_id: UUID
    var email: String
    var role: Role
}

struct ProfilePatch: Encodable { var lang: String }

struct NameParam: Encodable { var p_name: String }
struct LinkParams: Encodable { var p_receipt: UUID; var p_tx: UUID }
struct UnlinkParams: Encodable { var p_receipt: UUID }

struct ReadReceiptRequest: Encodable { var receipt_id: UUID; var force: Bool }
struct AIRead: Decodable {
    var total: Double?
    var date: String?
    var vendor: String?
    var receipt_no: String?
    var items: [String]?
}

struct ClaraMessage: Codable, Hashable { var role: String; var content: String }
struct ClaraRequest: Encodable {
    var structure_id: UUID
    var lang: String
    var today: String
    var messages: [ClaraMessage]
}
struct ClaraReply: Decodable {
    var text: String?
    var error: String?
}

/// Offline copy of the last data loaded for a structure.
struct Snapshot: Codable {
    var tx: [Tx]
    var receipts: [Receipt]
    var savedAt: Date
}

enum Category: String, CaseIterable, Identifiable {
    case food, craft, outing, transport, hygiene, other
    var id: String { rawValue }
}
