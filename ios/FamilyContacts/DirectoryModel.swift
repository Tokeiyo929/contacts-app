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
    private(set) var sendingCode = false
    private(set) var resendAt = Date.distantPast
    private(set) var loading = false
    private var token: String?
    private var updated: Date?
    private var pending: Task<Void, Never>?
    private let credentials: any SessionStore
    let api: ContactsAPI

    init(api: ContactsAPI = ContactsAPI(), credentials: any SessionStore = KeychainSession()) {
        self.api = api
        self.credentials = credentials
        token = credentials.read()
    }

    var signedIn: Bool { token != nil }
    var filtered: [Contact] {
        let query = Contact.normalized(search)
        return query.isEmpty ? contacts : contacts.filter { $0.matches(query) }
    }

    func clearLoginError() {
        if !signedIn { error = nil }
    }

    func sendCode(to phone: String) async -> Bool {
        guard !signedIn, !signingIn, !sendingCode, resendAt <= .now,
              let number = SMSLogin.number(phone) else { return false }
        sendingCode = true
        error = nil
        defer { sendingCode = false }
        do {
            try await api.sendCode(to: number)
            resendAt = Date.now.addingTimeInterval(60)
            return true
        } catch ContactsAPI.Failure.unauthorized {
            self.error = "请使用机主手机号。"
        } catch ContactsAPI.Failure.throttled(let wait) {
            resendAt = Date.now.addingTimeInterval(TimeInterval(wait))
            self.error = wait > 60 ? "短信已达发送上限，请稍后再试。" : "发送过于频繁，请稍后重试。"
        } catch {
            self.error = message(for: error)
        }
        return false
    }

    func login(phone: String, code: String) async {
        guard !signedIn, !signingIn, !sendingCode,
              let number = SMSLogin.number(phone), SMSLogin.validCode(code) else { return }
        signingIn = true
        error = nil
        defer { signingIn = false }
        do {
            let session = try await api.login(phone: number, code: code)
            if !credentials.save(session) { warning = "无法保存会话，下次打开时请重新登录。" }
            token = session
        } catch ContactsAPI.Failure.unauthorized {
            self.error = "手机号或验证码有误，或验证码已失效。"
        } catch {
            self.error = message(for: error)
        }
    }

    func logout() async {
        guard let token else { return }
        clearSession(expired: false)
        await api.logout(token)
    }

    private func clearSession(expired: Bool) {
        pending?.cancel()
        pending = nil
        token = nil
        updated = nil
        contacts = []
        tree = FamilyTree([])
        search = ""
        path = []
        loading = false
        warning = nil
        error = expired ? "登录已失效，请重新登录。" : nil
        if !credentials.clear() { error = "未能清除钥匙串中的会话，请解锁设备后重试。" }
    }

    func refresh(force: Bool = false) async {
        guard let token else { return }
        if let pending { return await pending.value }
        if !force, let updated, Date.now.timeIntervalSince(updated) < 60 { return }
        loading = true
        error = nil
        let task = Task {
            do {
                let result = try await api.contacts(token)
                guard !Task.isCancelled else { return }
                if result != contacts {
                    contacts = result
                    tree = FamilyTree(result)
                }
                updated = .now
            } catch {
                guard !Task.isCancelled else { return }
                if case ContactsAPI.Failure.unauthorized = error {
                    clearSession(expired: true)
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
