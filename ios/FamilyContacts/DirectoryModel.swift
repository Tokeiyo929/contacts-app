import Foundation
import Observation

@MainActor @Observable
final class DirectoryModel {
    enum Route: Hashable { case tree, detail(Int) }

    var path: [Route] = []
    var search = ""
    private(set) var contacts: [Contact] = []
    private(set) var tree = FamilyTree([])
    private(set) var error: String?
    private(set) var warning: String?
    private(set) var signingIn = false
    private(set) var loading = false
    private var pin: String?
    private var updated: Date?
    private var pending: Task<Void, Never>?
    private let credentials: any PinStore
    let api: ContactsAPI

    init(api: ContactsAPI = ContactsAPI(), credentials: any PinStore = KeychainPin()) {
        self.api = api
        self.credentials = credentials
        pin = credentials.read()
    }

    var signedIn: Bool { pin != nil }
    var filtered: [Contact] {
        let query = Contact.normalized(search)
        return query.isEmpty ? contacts : contacts.filter { $0.matches(query) }
    }

    func login(_ input: String) async {
        guard !signedIn, !signingIn, !input.isEmpty else { return }
        signingIn = true
        error = nil
        defer { signingIn = false }
        do {
            try await api.login(input)
            if !credentials.save(input) { warning = "无法保存密码，下次打开时请重新输入。" }
            pin = input
        } catch ContactsAPI.Failure.unauthorized {
            self.error = "密码错误，请重新输入。"
        } catch {
            self.error = message(for: error)
        }
    }

    func lock(expired: Bool = false) {
        pending?.cancel()
        pending = nil
        pin = nil
        updated = nil
        contacts = []
        tree = FamilyTree([])
        search = ""
        path = []
        loading = false
        warning = nil
        error = expired ? "登录已失效，请重新登录。" : nil
        if !credentials.clear() { error = "未能清除钥匙串中的密码，请解锁设备后重试。" }
    }

    func refresh(force: Bool = false) async {
        guard let pin else { return }
        if let pending { return await pending.value }
        if !force, let updated, Date.now.timeIntervalSince(updated) < 60 { return }
        loading = true
        error = nil
        let task = Task {
            do {
                let result = try await api.contacts(pin)
                guard !Task.isCancelled else { return }
                if result != contacts {
                    contacts = result
                    tree = FamilyTree(result)
                }
                updated = .now
            } catch {
                guard !Task.isCancelled else { return }
                if case ContactsAPI.Failure.unauthorized = error {
                    lock(expired: true)
                    return
                }
                self.error = message(for: error)
            }
            loading = false
            pending = nil
        }
        pending = task
        await task.value
    }

    private func message(for error: Error) -> String {
        if error is URLError { return "无法连接服务器，请检查网络。" }
        if case ContactsAPI.Failure.invalidResponse = error { return "服务器返回的数据格式有误。" }
        return "服务暂时不可用，请稍后重试。"
    }
}
