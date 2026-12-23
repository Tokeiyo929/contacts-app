import Foundation

struct ContactsAPI {
    enum Failure: Error { case unauthorized, invalidResponse, unavailable }
    private struct Login: Decodable { let ok: Bool }
    private struct Directory: Decodable { let contacts: [Contact] }

    private let base = URL(string: "https://contacts.tuqingyu.xyz/api")!
    let session: URLSession

    init(configuration: URLSessionConfiguration = .ephemeral) {
        configuration.timeoutIntervalForRequest = 20
        configuration.urlCache = nil
        session = URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }

    // 禁止把带有访问密码的请求重定向到其他地址。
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
        guard (200..<300).contains(http.statusCode) else { throw Failure.unavailable }
        guard let result = try? JSONDecoder().decode(T.self, from: data) else { throw Failure.invalidResponse }
        return result
    }

    func login(_ pin: String) async throws {
        var request = URLRequest(url: base.appending(path: "login"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["pin": pin])
        let result: Login = try await send(request)
        guard result.ok else { throw Failure.invalidResponse }
    }

    func contacts(_ pin: String) async throws -> [Contact] {
        var request = URLRequest(url: base.appending(path: "contacts"))
        request.setValue(pin, forHTTPHeaderField: "X-Pin")
        let result: Directory = try await send(request)
        guard Set(result.contacts.map(\.id)).count == result.contacts.count else { throw Failure.invalidResponse }
        return result.contacts.sorted(by: Contact.ordered)
    }
}
