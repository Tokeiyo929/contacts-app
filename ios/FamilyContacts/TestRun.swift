import SwiftUI

extension View {
    @ViewBuilder func testScreen(_ name: String) -> some View {
        #if DEBUG
        onAppear { if TestRun.active { TestRun.screen = name } }
        #else
        self
        #endif
    }
}

#if DEBUG
private final class MemorySession: SessionStore {
    var value: String?
    func read() -> String? { value }
    func save(_ token: String) -> Bool { value = token; return true }
    func clear() -> Bool { value = nil; return true }
}

@MainActor
enum TestRun {
    static let smoke = CommandLine.arguments.contains("-autoSmoke")
    static let active = smoke || CommandLine.arguments.contains("-autoTest")
    static var screen = ""
    private static var started = false
    private static let phone = "13000000000"
    private static let folder = FileManager.default.temporaryDirectory.appending(path: "checks")

    static func model() -> DirectoryModel {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [FixtureProtocol.self]
        return DirectoryModel(api: ContactsAPI(configuration: config), credentials: MemorySession())
    }

    static func start(_ directory: DirectoryModel) async {
        guard active, !started else { return }
        started = true
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if smoke { try await tour(directory) }
            else { try await regression() }
            try write("result.txt", "PASS")
        } catch {
            try? write("result.txt", "FAIL \(error)")
        }
        try? write("done.txt", "done")
    }

    private static func write(_ name: String, _ content: String) throws {
        try content.write(to: folder.appending(path: name), atomically: true, encoding: .utf8)
    }

    private enum Failure: Error { case timeout(String), check(Int) }

    private static func wait(_ label: String, until ready: () -> Bool) async throws {
        for _ in 0..<300 {
            if ready() { return }
            try await Task.sleep(for: .milliseconds(100))
        }
        throw Failure.timeout(label)
    }

    private static func capture(_ name: String, page: String) async throws {
        try await wait(page) { screen == page }
        try await Task.sleep(for: .milliseconds(850))
        try write("now-" + name, page)
        try await wait(name) { FileManager.default.fileExists(atPath: folder.appending(path: "ack-" + name).path) }
    }

    private static func tour(_ directory: DirectoryModel) async throws {
        try await capture("login", page: "login")
        let sent = await directory.sendCode(to: phone)
        try check(sent)
        await directory.login(phone: phone, code: "012345")
        try await wait("contacts") { directory.contacts.count == 7 && !directory.loading }
        try await capture("directory", page: "directory")
        directory.search = "林"
        try await capture("search", page: "directory")
        directory.search = ""
        directory.path = [0]
        try await capture("profile", page: "detail-0")
        guard let child = directory.family.relatives(of: 0).children.first(where: { $0.id == 2 }),
              let grandchild = directory.family.relatives(of: child.id).children.first else {
            throw Failure.check(#line)
        }
        directory.path.append(child.id)
        try await capture("family", page: "detail-2")
        directory.editingProfile = child
        try await capture("phones", page: "profile-editor")
        directory.editingProfile = nil
        try await Task.sleep(for: .milliseconds(800))
        directory.editing = child
        try await capture("edit", page: "edit-relationships")
        directory.editing = nil
        try await Task.sleep(for: .milliseconds(700))
        directory.path.append(grandchild.id)
        try await capture("relative", page: "detail-4")
        directory.path = []
        try await wait("back") { screen == "directory" }
    }

    private static func check(_ result: Bool, line: Int = #line) throws {
        if !result { throw Failure.check(line) }
    }

    private static func regression() async throws {
        try check(SMSLogin.number("+86 130-0000-0000") == "+86" + phone)
        try check(SMSLogin.number("8613000000000") == "+86" + phone)
        try check(SMSLogin.number("12345678901") == nil && SMSLogin.number("+1" + phone) == nil)
        try check(!SMSLogin.validCode("12345") && !SMSLogin.validToken("obsolete"))
        let limited = model()
        FixtureProtocol.nextStatus(429)
        let throttled = await limited.sendCode(to: phone)
        try check(!throttled && limited.error != nil && limited.resendAt.timeIntervalSinceNow > 60)

        let store = MemorySession()
        let directory = DirectoryModel(api: model().api, credentials: store)
        FixtureProtocol.nextStatus(401)
        let rejected = await directory.sendCode(to: phone)
        try check(!rejected && !directory.signedIn && directory.error != nil)
        let sent = await directory.sendCode(to: phone)
        try check(sent && directory.resendAt > Date.now && store.read() == nil)
        let repeated = await directory.sendCode(to: phone)
        try check(!repeated)
        FixtureProtocol.nextStatus(401)
        await directory.login(phone: phone, code: "111111")
        try check(!directory.signedIn && directory.error != nil && store.read() == nil)
        await directory.login(phone: phone, code: "012345")
        try check(directory.signedIn && store.read() == FixtureProtocol.token)
        try check(DirectoryModel(api: directory.api, credentials: store).signedIn)
        async let first: Void = directory.refresh(force: true)
        async let second: Void = directory.refresh(force: true)
        _ = await (first, second)
        await directory.refresh()
        try check(FixtureProtocol.listCount == 1 && directory.contacts.count == 7)
        try check(directory.contacts.map(\.id) == [2, 0, 1, 4, 3, 5, 6])
        try check(directory.family.relatives(of: 4).parents.map(\.id) == [2, 3])
        directory.search = "（010） 5555"
        try check(directory.filtered.map(\.id) == [2, 0, 1])
        directory.search = "（010） 5555-0100"
        try check(directory.filtered.map(\.id) == [0])
        directory.search = "555-0181"
        try check(directory.filtered.map(\.id) == [2])
        guard let person = directory.filtered.first else { throw Failure.check(#line) }
        directory.editingProfile = person
        FixtureProtocol.nextStatus(500)
        do {
            try await directory.saveProfile(person, phones: [], birthday: "")
            throw Failure.check(#line)
        } catch ContactsAPI.Failure.unavailable {}
        try check(directory.editingProfile == person && directory.filtered == [person])
        try await directory.saveProfile(person, phones: ["010-5555-0133", "010-5555-0155"], birthday: "1980-02-29")
        try check(directory.editingProfile == nil && directory.filtered.isEmpty)
        directory.search = "55550155"
        try check(directory.filtered.first?.birthday == "1980-02-29" && directory.filtered.first?.birthYear == 1980)
        try check(directory.family.relatives(of: 4).parents.map(\.id) == [2, 3])
        FixtureProtocol.nextStatus(500)
        await directory.refresh(force: true)
        try check(directory.contacts.count == 7 && directory.error != nil)
        try check(directory.signedIn && store.read() == FixtureProtocol.token)
        directory.path = [0, 2]
        FixtureProtocol.nextStatus(401)
        await directory.refresh(force: true)
        try check(!directory.signedIn && store.read() == nil && directory.contacts.isEmpty && directory.search.isEmpty)
        try check(directory.family.relatives(of: 4).parents.isEmpty && directory.path.isEmpty && !directory.loading)
        await directory.login(phone: phone, code: "012345")
        await directory.refresh()
        try check(directory.signedIn && directory.contacts.count == 7 && store.read() == FixtureProtocol.token)

        directory.editing = directory.contacts.first { $0.id == 2 }
        var draft = RelationshipDraft(directory.family.relatives(of: 2))
        draft.current[.children].remove(4)
        for status in [409, 422, 500] {
            FixtureProtocol.nextStatus(status)
            do {
                try await directory.saveRelationships(draft, for: 2)
                throw Failure.check(#line)
            } catch ContactsAPI.Failure.conflict { try check(status == 409) }
            catch ContactsAPI.Failure.rejected(let reason) { try check(status == 422 && reason == "亲子关系有冲突。") }
            catch ContactsAPI.Failure.unavailable { try check(status == 500) }
            try check(directory.editing?.id == 2 && !directory.saving && draft.changed)
            try check(directory.family.relatives(of: 2).children.map(\.id) == [4])
        }
        try await directory.saveRelationships(draft, for: 2)
        try check(directory.editing == nil && !directory.saving && directory.contacts.count == 7)
        try check(directory.contacts.map(\.id) == [2, 0, 1, 3, 5, 4, 6])
        try check(directory.family.relatives(of: 2).children.isEmpty)
        try check(directory.family.relatives(of: 4).parents.map(\.id) == [3])
        try check(directory.family.relatives(of: 3).children.map(\.id) == [4])
        directory.editing = directory.contacts.first { $0.id == 2 }
        var restore = RelationshipDraft(directory.family.relatives(of: 2))
        restore.current[.children].insert(4)
        FixtureProtocol.nextStatus(401)
        do {
            try await directory.saveRelationships(restore, for: 2)
            throw Failure.check(#line)
        } catch ContactsAPI.Failure.unauthorized {}
        try check(!directory.signedIn && directory.editing == nil && !directory.saving)
        try check(store.read() == nil && directory.contacts.isEmpty)
    }
}
#endif
