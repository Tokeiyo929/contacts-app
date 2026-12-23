import Foundation
import Security

protocol PinStore {
    func read() -> String?
    func save(_ pin: String) -> Bool
    func clear() -> Bool
}

struct KeychainPin: PinStore {
    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: Bundle.main.bundleIdentifier ?? "com.tokeiyo929.contacts",
         kSecAttrAccount as String: "contacts_pin"]
    }

    func read() -> String? {
        var search = query
        search[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(search as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func save(_ pin: String) -> Bool {
        guard clear() else { return false }
        var item = query
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        item[kSecValueData as String] = Data(pin.utf8)
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    func clear() -> Bool {
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
