import Foundation

struct Contact: Decodable, Identifiable, Equatable {
    enum Gender: String, Decodable { case male = "男", female = "女" }

    let id: Int
    let isSelf: Bool
    let name: String
    var phones: [String]
    var birthday: String
    var birthYear: Int? { Int(Birthday(birthday).year) }
    let region: String
    let avatar: URL?
    let gender: Gender?
    let isDeceased: Bool?
    let courtesyName: String
    let notes: String
    let family: Family?

    private enum CodingKeys: String, CodingKey {
        case id, name, phones, birthday, province, city, avatar_url, notes, tags
        case gender, is_deceased, courtesy_name, is_self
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
        isSelf = try fields.decodeIfPresent(Bool.self, forKey: .is_self) ?? false
        name = text(.name).isEmpty ? "未命名" : text(.name)
        phones = PersonProfile.cleanPhones(try fields.decodeIfPresent([String].self, forKey: .phones) ?? [])
        birthday = text(.birthday)
        let parts = [text(.province), text(.city)].map { Self.regions[$0] ?? $0 }
        region = parts[0] == parts[1] ? parts[0] : parts.filter { !$0.isEmpty }.joined(separator: " · ")
        let url = URL(string: text(.avatar_url))
        avatar = url?.scheme?.lowercased() == "https" ? url : nil
        gender = try fields.decodeIfPresent(Gender.self, forKey: .gender)
        isDeceased = try fields.decodeIfPresent(Bool.self, forKey: .is_deceased)
        courtesyName = text(.courtesy_name)
        notes = text(.notes)
        family = (try? fields.decode(Family.self, forKey: .tags))
            ?? (try? JSONDecoder().decode(Family.self, from: Data(text(.tags).utf8)))
    }

    static func normalized(_ value: String) -> String {
        value.lowercased().filter { !$0.isWhitespace && !"()（）-".contains($0) }
    }

    func matchingPhone(_ normalizedQuery: String) -> String? {
        phones.first { Self.normalized($0).contains(normalizedQuery) }
    }

    func matches(_ query: String) -> Bool {
        query.isEmpty || Self.normalized(name).contains(query) || matchingPhone(query) != nil
    }

    static func dialURL(for phone: String) -> URL? {
        let number = Self.normalized(phone)
        let digits = number.hasPrefix("+") ? number.dropFirst() : number[...]
        guard !digits.isEmpty, digits.allSatisfy({ $0.isASCII && $0.isNumber }) else { return nil }
        return URL(string: "tel:" + number)
    }
}
