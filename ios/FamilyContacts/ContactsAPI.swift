import Foundation

struct ContactsAPI {
    enum Failure: Error { case unauthorized, invalidResponse, unavailable, throttled(Int) }
    private struct OK: Decodable { let ok: Bool }
    private struct Login: Decodable { let ok: Bool; let token: String }
    private struct Throttle: Decodable { let retryAfter: Int }
    private struct Directory: Decodable { let contacts: [Contact] }

    private let base = URL(string: "https://contacts.tuqingyu.xyz")!
    let session: URLSession

    init(configuration: URLSessionConfiguration = .ephemeral) {
        configuration.timeoutIntervalForRequest = 20
        configuration.urlCache = nil
        session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }

    // 禁止把手机号、验证码或会话令牌重定向到其他地址。
    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private func send<T: Decodable>(_ request: URLRequest) async throws -> T {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw Failure.invalidResponse }
        if http.statusCode == 401 { throw Failure.unauthorized }
        if http.statusCode == 429 {
            let wait = try? JSONDecoder().decode(Throttle.self, from: data).retryAfter
            throw Failure.throttled(max(1, wait ?? 60))
        }
        guard (200..<300).contains(http.statusCode) else { throw Failure.unavailable }
        guard let result = try? JSONDecoder().decode(T.self, from: data) else { throw Failure.invalidResponse }
        return result
    }

    private func post<T: Decodable>(_ path: String, body: [String: String]) async throws -> T {
        var request = URLRequest(url: base.appending(path: path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(body)
        return try await send(request)
    }

    func sendCode(to phone: String) async throws {
        let result: OK = try await post("auth/send", body: ["phone": phone])
        guard result.ok else { throw Failure.invalidResponse }
    }

    func login(phone: String, code: String) async throws -> String {
        let result: Login = try await post("auth/verify", body: ["phone": phone, "code": code])
        guard result.ok, SMSLogin.validToken(result.token) else { throw Failure.invalidResponse }
        return result.token
    }

    func logout(_ token: String) async {
        var request = URLRequest(url: base.appending(path: "auth/logout"))
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        _ = try? await session.data(for: request)
    }

    func contacts(_ token: String) async throws -> [Contact] {
        var request = URLRequest(url: base.appending(path: "api/contacts"))
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        let result: Directory = try await send(request)
        guard Set(result.contacts.map(\.id)).count == result.contacts.count else { throw Failure.invalidResponse }
        return result.contacts.sorted(by: Contact.ordered)
    }
}
