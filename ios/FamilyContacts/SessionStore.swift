import Foundation
import Security

protocol SessionStore {
    func read() -> String?
    func save(_ token: String) -> Bool
    func clear() -> Bool
}

struct KeychainSession: SessionStore {
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: Bundle.main.bundleIdentifier ?? "com.tokeiyo929.contacts",
         kSecAttrAccount as String: "contacts_session"]
    }

    func read() -> String? {
        var obsolete = query
        obsolete[kSecAttrAccount as String] = "contacts_pin"
        SecItemDelete(obsolete as CFDictionary)
        var search = query
        search[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(search as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data, let token = String(data: data, encoding: .utf8),
              SMSLogin.validToken(token) else { return nil }
        return token
    }

    func save(_ token: String) -> Bool {
        guard clear() else { return false }
        var item = query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        item[kSecValueData as String] = Data(token.utf8)
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    func clear() -> Bool {
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
