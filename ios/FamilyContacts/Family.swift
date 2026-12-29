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

struct FamilyProfile {
    struct Member: Identifiable {
        let person: Contact
        let role: String
        var id: Int { person.id }
    }

    let parents: [Member]
    let spouses: [Member]
    let children: [Member]
    let siblings: [Member]

    init(relatives: FamilyIndex.Relatives) {
        func group(_ people: [Contact], male: String, female: String, unknown: String) -> [Member] {
            people.map { person in
                let role: String
                switch person.gender {
                case .male: role = male
                case .female: role = female
                case nil: role = unknown
                }
                return Member(person: person, role: role)
            }
        }

        parents = group(relatives.parents, male: "父亲", female: "母亲", unknown: "家长")
        spouses = group(relatives.spouses, male: "丈夫", female: "妻子", unknown: "配偶")
        children = group(relatives.children, male: "儿子", female: "女儿", unknown: "子女")
        siblings = group(relatives.siblings, male: "兄弟", female: "姐妹", unknown: "兄弟姐妹")
    }
}

enum RelationshipGroup: String, CaseIterable, Identifiable {
    case parents = "父母"
    case spouses = "配偶"
    case children = "子女"
    var id: String { rawValue }
}

struct RelationshipDraft: Encodable {
    struct Links: Encodable, Equatable {
        var parents: Set<Int>
        var spouses: Set<Int>
        var children: Set<Int>

        subscript(group: RelationshipGroup) -> Set<Int> {
            get {
                switch group {
                case .parents: return parents
                case .spouses: return spouses
                case .children: return children
                }
            }
            set {
                switch group {
                case .parents: parents = newValue
                case .spouses: spouses = newValue
                case .children: children = newValue
                }
            }
        }
    }

    let previous: Links
    var current: Links
    var changed: Bool { current != previous }

    init(_ relatives: FamilyIndex.Relatives) {
        let links = Links(parents: Set(relatives.parents.map(\.id)),
                          spouses: Set(relatives.spouses.map(\.id)),
                          children: Set(relatives.children.map(\.id)))
        previous = links
        current = links
    }

    func otherGroup(for id: Int, excluding group: RelationshipGroup) -> RelationshipGroup? {
        RelationshipGroup.allCases.first { $0 != group && current[$0].contains(id) }
    }
}
