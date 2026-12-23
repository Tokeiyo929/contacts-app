import Foundation

struct Contact: Decodable, Identifiable, Equatable {
    let id: Int
    let name: String
    let phone: String
    let region: String
    let avatar: URL?
    let description: String
    let added: Date?
    let family: Family?
    private let index: String

    private enum CodingKeys: String, CodingKey {
        case id, name, phone, province, city, avatar_url, description, added_at, tags
    }

    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        func text(_ key: CodingKeys) -> String {
            (try? fields.decode(String.self, forKey: key))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        }
        if let number = try? fields.decode(Int.self, forKey: .id) {
            id = number
        } else if let number = Int(text(.id)) {
            id = number
        } else {
            throw DecodingError.dataCorruptedError(forKey: .id, in: fields, debugDescription: "联系人编号无效")
        }
        name = text(.name).isEmpty ? "未命名" : text(.name)
        phone = text(.phone)
        index = Self.normalized(name) + " " + Self.normalized(phone)
        let parts = [text(.province), text(.city)].map { Self.regions[$0] ?? $0 }
        region = parts[0] == parts[1] ? parts[0] : parts.filter { !$0.isEmpty }.joined(separator: " · ")
        let url = URL(string: text(.avatar_url))
        avatar = url?.scheme?.lowercased() == "https" ? url : nil
        description = text(.description)
        let date = text(.added_at)
        added = (try? Date(date, strategy: .iso8601.time(includingFractionalSeconds: true)))
            ?? (try? Date(date, strategy: .iso8601))
            ?? (try? Date(date, strategy: .iso8601.year().month().day()))
        family = (try? fields.decode(Family.self, forKey: .tags))
            ?? (try? JSONDecoder().decode(Family.self, from: Data(text(.tags).utf8)))
    }

    static func normalized(_ value: String) -> String {
        value.lowercased().filter { !$0.isWhitespace && !"()（）-".contains($0) }
    }

    static func ordered(_ a: Contact, _ b: Contact) -> Bool {
        if a.added != b.added { return (a.added ?? .distantFuture) < (b.added ?? .distantFuture) }
        return a.name.compare(b.name, locale: Locale(identifier: "zh-Hans-CN")) == .orderedAscending
    }

    func matches(_ query: String) -> Bool { query.isEmpty || index.contains(query) }

    var dialURL: URL? {
        let number = Self.normalized(phone)
        let digits = number.hasPrefix("+") ? number.dropFirst() : number[...]
        guard !digits.isEmpty, digits.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        return URL(string: "tel:" + number)
    }

    var birthYear: String? {
        guard let range = description.range(of: #"生于\s*\d{4}"#, options: .regularExpression) else { return nil }
        return String(description[range].suffix(4))
    }
}
