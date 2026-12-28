import Foundation

enum SMSLogin {
    static func number(_ input: String) -> String? {
        var digits = input.filter { !$0.isWhitespace && $0 != "-" }
        if digits.hasPrefix("+86") { digits.removeFirst(3) }
        else if digits.count == 13, digits.hasPrefix("86") { digits.removeFirst(2) }
        guard digits.wholeMatch(of: #/1[3-9][0-9]{9}/#) != nil else { return nil }
        return "+86" + digits
    }

    static func validCode(_ code: String) -> Bool {
        code.wholeMatch(of: #/[0-9]{6}/#) != nil
    }

    static func validToken(_ token: String) -> Bool {
        token.wholeMatch(of: #/[a-f0-9]{64}/#) != nil
    }
}
