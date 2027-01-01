#if DEBUG
import Foundation

final class FixtureProtocol: URLProtocol {
    private static let lock = NSLock()
    private static var status = 200
    private static var count = 0
    static let token = String(repeating: "a", count: 64)
    static var listCount: Int { lock.withLock { count } }
    static func nextStatus(_ code: Int) { lock.withLock { status = code } }

    private static let directory = #"""
    {"contacts":[
      {"id":0,"name":"林知远","phones":["(010) 5555-0100"],"province":"Fujian","city":"Fuzhou","gender":"男","birthday":"1954","courtesy_name":"明远","is_deceased":true,"notes":"喜欢摄影和园艺。\n每年春节都会整理全家福，给大家寄一份相册。","tags":{"zid":20,"gen":1,"sp":[21]}},
      {"id":1,"name":"周兰","phones":["010 5555 0101"],"gender":"女","birthday":"1956","tags":{"zid":21,"gen":1}},
      {"id":2,"is_self":true,"name":"林晓","phones":["010 5555 0112","+1 202 555 0181"],"gender":"女","birthday":"1980","notes":"爱好登山和摄影。","tags":{"zid":22,"gen":2,"pa":[20,21],"sp":[23]}},
      {"id":3,"name":"陈云","phones":["+1 (202) 555-0142"],"gender":"男","birthday":null,"tags":{"zid":23}},
      {"id":4,"name":"林安","city":"Shanghai","province":"Shanghai","gender":"女","birthday":"2010","tags":{"zid":24,"gen":3,"pa":[22,23]}},
      {"id":5,"name":"林远帆（海外工作，周末联系）","phones":["+1 202 555 0105"],"avatar_url":"https://fixture.invalid/missing","tags":{"zid":25,"pa":[20,21]}},
      {"id":6,"name":"","tags":[]}
    ]}
    """#

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        guard let url = request.url, url.host == "contacts.tuqingyu.xyz",
              ["/auth/send", "/auth/verify", "/api/contacts", "/api/contacts/2", "/api/contacts/2/relationships"].contains(url.path) else {
            client?.urlProtocol(self, didFailWithError: URLError(.unsupportedURL))
            return
        }
        let list = url.path == "/api/contacts"
        let edit = url.path == "/api/contacts/2/relationships"
        let profile = url.path == "/api/contacts/2"
        let auth = request.value(forHTTPHeaderField: "Authorization")
        let valid = request.httpMethod == (list ? "GET" : edit ? "PUT" : profile ? "PATCH" : "POST") &&
            (list || edit || profile ? auth == "Bearer " + Self.token : auth == nil) &&
            (list || request.value(forHTTPHeaderField: "Content-Type") == "application/json")
        let status = Self.lock.withLock {
            if list { Self.count += 1 }
            defer { Self.status = 200 }
            return valid ? Self.status : 400
        }
        if list { Thread.sleep(forTimeInterval: 0.25) }
        let body: String
        if status == 429 { body = #"{"ok":false,"retryAfter":120}"# }
        else if status == 422 { body = #"{"error":"亲子关系有冲突。"}"# }
        else if status != 200 { body = #"{"ok":false}"# }
        else if edit { body = Self.directory.replacingOccurrences(of: "[22,23]", with: "[23]") }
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
