#if DEBUG
import Foundation

final class FixtureProtocol: URLProtocol {
    private static let lock = NSLock()
    private static var status = 200
    private static var count = 0
    static let token = String(repeating: "a", count: 64)
    private static var loggedOut = false
    static var didLogout: Bool { lock.withLock { loggedOut } }
    static var listCount: Int { lock.withLock { count } }
    static func nextStatus(_ code: Int) { lock.withLock { status = code } }

    private static let directory = #"""
    {"contacts":[
      {"id":0,"name":"林知远","phone":"(010) 5555-0100","province":"Fujian","city":"Fuzhou","gender":"男","birth_year":1954,"courtesy_name":"明远","is_deceased":true,"notes":"喜欢摄影和园艺。\n每年春节都会整理全家福，给大家寄一份相册。","added_at":"2020-06-01T11:00:00.000Z","tags":{"zid":20,"gen":1,"sp":[21]}},
      {"id":1,"name":"周兰","phone":"010 5555 0101","gender":"女","birth_year":1956,"added_at":"2020-06-02T00:00:00Z","tags":{"zid":21,"gen":1}},
      {"id":2,"name":"林晓","phone":"010 5555 0112","gender":"女","birth_year":1980,"notes":"爱好登山和摄影。","tags":{"zid":22,"gen":2,"pa":[20,21],"sp":[23]}},
      {"id":3,"name":"陈云","phone":"+1 (202) 555-0142","gender":"男","birth_year":null,"tags":{"zid":23}},
      {"id":4,"name":"林安","city":"Shanghai","province":"Shanghai","gender":"女","birth_year":2010,"tags":{"zid":24,"gen":3,"pa":[22,23]}},
      {"id":5,"name":"林远帆（海外工作，周末联系）","phone":"+1 202 555 0105","avatar_url":"https://fixture.invalid/missing","tags":{"zid":25,"pa":[20,21]}},
      {"id":6,"name":"","tags":[]}
    ]}
    """#

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        guard let url = request.url, url.host == "contacts.tuqingyu.xyz",
              ["/auth/send", "/auth/verify", "/auth/logout", "/api/contacts"].contains(url.path) else {
            client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
            return
        }
        let list = url.path == "/api/contacts"
        let logout = url.path == "/auth/logout"
        let auth = request.value(forHTTPHeaderField: "Authorization")
        let valid = request.httpMethod == (list ? "GET" : "POST") &&
            (list || logout ? auth == "Bearer " + Self.token :
                auth == nil && request.value(forHTTPHeaderField: "Content-Type") == "application/json")
        let status = Self.lock.withLock {
            if list { Self.count += 1 }
            if logout && valid { Self.loggedOut = true }
            defer { Self.status = 200 }
            return valid ? Self.status : 400
        }
        if list { Thread.sleep(forTimeInterval: 0.25) }
        let body: String
        if status == 429 { body = #"{"ok":false,"retryAfter":120}"# }
        else if status != 200 { body = #"{"ok":false}"# }
        else if list { body = Self.directory }
        else if url.path == "/auth/verify" { body = #"{"ok":true,"token":"\#(Self.token)"}"# }
        else { body = #"{"ok":true}"# }
        let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
}
#endif
