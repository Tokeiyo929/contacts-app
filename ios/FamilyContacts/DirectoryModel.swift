import Foundation
import Observation

@MainActor @Observable
final class DirectoryModel {
    var path: [Int] = []
    var editing: Contact?
    var editingProfile: Contact?
    private(set) var saving = false
    var search = ""
    private(set) var contacts: [Contact] = []
    private var duplicateNames: Set<String> = []
    private(set) var family = FamilyIndex([])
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
    func relationshipName(_ contact: Contact) -> String {
        duplicateNames.contains(contact.name) ? "\(contact.name) #\(contact.id)" : contact.name
    }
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

    private func clearExpiredSession() {
        editing = nil
        editingProfile = nil
        token = nil
        updated = nil
        contacts = []
        duplicateNames = []
        family = FamilyIndex([])
        search = ""
        path = []
        warning = nil
        error = "登录已失效，请重新登录。"
        if !credentials.clear() { error = "未能清除钥匙串中的会话，请解锁设备后重试。" }
    }

    private func apply(_ result: [Contact]) {
        let index = FamilyIndex(result)
        let ordered = index.directoryOrder(result)
        if ordered != contacts {
            contacts = ordered
            duplicateNames = Set(Dictionary(grouping: result, by: \.name).filter { $0.value.count > 1 }.keys)
            family = index
        }
        error = nil
        updated = .now
    }

    func saveRelationships(_ draft: RelationshipDraft, for id: Int) async throws {
        guard !saving, draft.changed else { return }
        saving = true
        defer { saving = false }
        // 先等正在进行的读取结束，防止它的旧结果覆盖保存后的资料。
        if let pending { await pending.value }
        guard let token else { throw ContactsAPI.Failure.unauthorized }
        do {
            let result = try await api.saveRelationships(draft, for: id, token: token)
            apply(result)
            editing = nil
        } catch ContactsAPI.Failure.unauthorized {
            clearExpiredSession()
            throw ContactsAPI.Failure.unauthorized
        }
    }

    func saveProfile(_ person: Contact, phones: [String], birthday: String) async throws {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        if let pending { await pending.value }
        guard let token else { throw ContactsAPI.Failure.unauthorized }
        guard let index = contacts.firstIndex(where: { $0.id == person.id }) else { throw ContactsAPI.Failure.conflict }
        let newPhones = phones == person.phones ? nil : phones
        let newBirthday = birthday == person.birthday ? nil : birthday
        do {
            try await api.saveProfile(id: person.id, phones: newPhones, birthday: newBirthday, token: token)
            var result = contacts
            if let newPhones { result[index].phones = newPhones }
            if let newBirthday { result[index].birthday = newBirthday }
            apply(result)
            editingProfile = nil
        } catch ContactsAPI.Failure.unauthorized {
            clearExpiredSession()
            throw ContactsAPI.Failure.unauthorized
        }
    }

    func refresh(force: Bool = false) async {
        guard !saving, (editing == nil && editingProfile == nil) || force else { return }
        guard let token else { return }
        if let pending { return await pending.value }
        if !force, let updated, Date.now.timeIntervalSince(updated) < 60 { return }
        loading = true
        error = nil
        let task = Task {
            defer {
                loading = false
                pending = nil
            }
            do {
                let result = try await api.contacts(token)
                guard !Task.isCancelled else { return }
                apply(result)
            } catch {
                guard !Task.isCancelled else { return }
                if case ContactsAPI.Failure.unauthorized = error {
                    clearExpiredSession()
                    return
                }
                self.error = message(for: error)
            }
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
