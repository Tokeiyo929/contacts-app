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
