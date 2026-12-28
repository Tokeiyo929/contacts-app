import Foundation

struct Family: Decodable, Equatable {
    let id: String
    let generation: Int?
    let parents: [String]
    let spouses: [String]

    private struct Reference: Decodable {
        let value: String?
        init(from decoder: Decoder) throws {
            let container = try decoder.singleValueContainer()
            if let number = try? container.decode(Int.self) {
                value = String(number)
            } else {
                value = (try? container.decode(String.self))?.trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
    }

    private enum CodingKeys: CodingKey { case zid, gen, pa, sp }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        guard let key = try fields.decode(Reference.self, forKey: .zid).value, !key.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .zid, in: fields, debugDescription: "缺少族记编号")
        }
        id = key
        let gen = Int((try? fields.decode(Reference.self, forKey: .gen).value) ?? "")
        generation = gen.flatMap { (1...9_007_199_254_740_991).contains($0) ? $0 : nil }
        func references(_ key: CodingKeys) -> [String] {
            (try? fields.decode([Reference].self, forKey: key))?.compactMap(\.value) ?? []
        }
        parents = references(.pa)
        spouses = references(.sp)
    }
}

// 旧版导入把亲属和自由备注混在 description 里。名字只用于补充称谓，不用于关联联系人。
struct FamilyProfile {
    struct Member: Identifiable {
        let person: Contact?
        let name: String
        let role: String
        var id: String { person.map { "id-\($0.id)" } ?? "\(role)-\(name)" }
    }

    let parents: [Member]
    let spouses: [Member]
    let children: [Member]
    let siblings: [Member]
    let notes: String

    init(_ person: Contact, relatives: FamilyIndex.Relatives) {
        var legacy: [Member] = []
        var text: [String] = []
        let field = #/(?:^|[\s,，;；。|·])(?:生)?(父亲|母亲|父|母|配偶|丈夫|妻子|子女|儿子|女儿|兄弟姐妹)\s*[:：是]\s*([^\s,，;；。|·]+)/#
        let hasLinks = !relatives.parents.isEmpty || !relatives.spouses.isEmpty ||
            !relatives.children.isEmpty || !relatives.siblings.isEmpty
        let separators = CharacterSet.whitespaces.union(CharacterSet(charactersIn: ",，;；|·"))
        for line in person.description.split(whereSeparator: \.isNewline) {
            let matches = line.matches(of: field)
            for match in matches {
                let key = String(match.output.1)
                let role = key == "父" ? "父亲" : key == "母" ? "母亲" : key
                for name in match.output.2.split(separator: "、") {
                    guard !["无", "未知", "不详", "暂无", "-"].contains(String(name)) else { continue }
                    let member = Member(person: nil, name: String(name), role: role)
                    if !legacy.contains(where: { $0.id == member.id }) { legacy.append(member) }
                }
            }
            // 同一行可能还写有普通备注，只移除已在详情中展示的字段。
            var note = String(line).replacing(field, with: "")
            if hasLinks || person.family != nil {
                note = note.replacing(#/(?:^|[\s·|])(?:父亲|母亲|配偶|子女|兄弟姐妹)\s+[^\s,，;；。|·]+/#, with: "")
                    .replacing(#/^(?:族记\s*)?·\s*[男女](?=$|[\s·，,；;|])/#, with: "")
                    .replacing(#/^[\s·|]*第\s*\d+\s*代(?=$|[\s·，,；;。|])/#, with: "")
            }
            note = note.replacing(#/^[\s·|]*生于\s*\d{4}\s*年?(?=$|[\s，,；;。|·])/#, with: "")
            if note != String(line) {
                note = note.trimmingCharacters(in: separators)
                if note.hasPrefix("。") { note.removeFirst() }
            }
            if !note.isEmpty { text.append(note) }
        }
        notes = text.joined(separator: "\n")

        func group(_ contacts: [Contact], roles: [String], male: String, female: String) -> [Member] {
            let entries = legacy.filter { roles.contains($0.role) }
            // 仅有文字的关系也可展示，但不让同名者产生错误跳转。
            guard !contacts.isEmpty else { return entries }
            return contacts.map { contact in
                let role: String
                if let entry = entries.first(where: { $0.name == contact.name && $0.role != roles[0] }) {
                    role = entry.role
                } else if contact.description.contains(#/·\s*女(?=$|[\s·，,；;|])/#) {
                    role = female
                } else if contact.description.contains(#/·\s*男(?=$|[\s·，,；;|])/#) {
                    role = male
                } else {
                    role = roles[0]
                }
                return Member(person: contact, name: contact.name, role: role)
            }
        }
        parents = group(relatives.parents, roles: ["家长", "父亲", "母亲"], male: "父亲", female: "母亲")
        spouses = group(relatives.spouses, roles: ["配偶", "丈夫", "妻子"], male: "丈夫", female: "妻子")
        children = group(relatives.children, roles: ["子女", "儿子", "女儿"], male: "儿子", female: "女儿")
        siblings = group(relatives.siblings, roles: ["兄弟姐妹"], male: "兄弟", female: "姐妹")
    }
}
