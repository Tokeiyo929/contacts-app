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
private final class MemoryPin: PinStore {
    var value: String?
    func read() -> String? { value }
    func save(_ pin: String) -> Bool { value = pin; return true }
    func clear() -> Bool { value = nil; return true }
}

@MainActor
enum TestRun {
    static let smoke = CommandLine.arguments.contains("-autoSmoke")
    static let active = smoke || CommandLine.arguments.contains("-autoTest")
    static var screen = ""
    private static var started = false
    private static let folder = FileManager.default.temporaryDirectory.appending(path: "checks")

    static func model() -> DirectoryModel {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [FixtureProtocol.self]
        return DirectoryModel(api: ContactsAPI(configuration: config), credentials: MemoryPin())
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
        await directory.login("fixture")
        try await wait("contacts") { directory.contacts.count == 7 && !directory.loading }
        try await capture("directory", page: "directory")
        directory.search = "林"
        try await capture("search", page: "directory")
        directory.search = ""
        directory.path = [.detail(0)]
        try await capture("profile", page: "detail-0")
        directory.path = []
        try await wait("back") { screen == "directory" }
        directory.path.append(.tree)
        try await capture("tree", page: "tree")
        directory.path.append(.detail(4))
        try await capture("relative", page: "detail-4")
    }

    private static func check(_ result: Bool, line: Int = #line) throws {
        if !result { throw Failure.check(line) }
    }

    private static func regression() async throws {
        let store = MemoryPin()
        let directory = DirectoryModel(api: model().api, credentials: store)
        FixtureProtocol.nextStatus(401)
        await directory.login("wrong")
        try check(!directory.signedIn && directory.error != nil && store.read() == nil)
        await directory.login("fixture")
        try check(directory.signedIn && store.read() == "fixture")
        async let first: Void = directory.refresh(force: true)
        async let second: Void = directory.refresh(force: true)
        _ = await (first, second)
        await directory.refresh()
        try check(FixtureProtocol.listCount == 1 && directory.contacts.count == 7)
        directory.search = "（010） 5555"
        try check(directory.filtered.map(\.id) == [0, 1])
        directory.search = "（010） 5555-0100"
        try check(directory.filtered.map(\.id) == [0])
        FixtureProtocol.nextStatus(500)
        await directory.refresh(force: true)
        try check(directory.contacts.count == 7 && directory.error != nil)
        FixtureProtocol.nextStatus(401)
        await directory.refresh(force: true)
        try check(!directory.signedIn && store.read() == nil && directory.contacts.isEmpty && directory.search.isEmpty)
        await directory.login("fixture")
        let refresh = Task { await directory.refresh() }
        try await wait("refresh") { directory.loading }
        directory.lock()
        await refresh.value
        try check(!directory.signedIn && directory.contacts.isEmpty && store.read() == nil)
    }
}
#endif
