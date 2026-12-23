import CoreGraphics
import Foundation

@main
enum CoreTests {
    static func main() throws {
        setvbuf(stdout, nil, _IOLBF, 0)
        let sample = #"""
        [
          {"id":0,"name":" A b ","phone":"+86 （138） 0000-1234","added_at":"2021-06-08T00:00:00.000Z","tags":"{\"zid\":0,\"gen\":\"2\",\"pa\":[2,2,0,44]}"},
          {"id":"1","name":"B","description":"·女 生于 1990","tags":{"zid":1,"sp":[0,0],"gen":3}},
          {"id":2,"name":"C","added_at":"2020-01-01T00:00:00Z","tags":{"zid":2,"sp":"broken"}},
          {"id":3,"tags":{"zid":0}}, {"id":4,"tags":"{"},
          {"id":5,"phone":"123;456","tags":[],"province":"Shanghai","city":"上海"}
        ]
        """#
        let contacts = try JSONDecoder().decode([Contact].self, from: Data(sample.utf8))
        precondition(contacts.sorted(by: Contact.ordered).prefix(2).map(\.id) == [2, 0])
        precondition(contacts[0].matches("ab") && contacts[0].matches("1380000"))
        precondition(contacts[0].dialURL?.absoluteString == "tel:+8613800001234")
        precondition(contacts[5].dialURL == nil && contacts[5].region == "上海")
        precondition(contacts[1].birthYear == "1990" && contacts[3].name == "未命名")
        print("PASS directory")
        let tree = FamilyTree(contacts)
        precondition(tree.people.map(\.id) == [0,1,2])
        precondition(tree.parents == [.init(from: 2, to: 0)] && tree.spouses.count == 1)
        precondition(tree.frames[0].midY == tree.frames[1].midY && tree.frames[2].midY < tree.frames[0].midY)
        precondition(FamilyTree([]).size == .zero)
        func graph(_ parents: [[Int]]) throws -> FamilyTree {
            let rows: [[String: Any]] = parents.enumerated().map { i, ids in
                ["id": i, "tags": ["zid": i, "pa": ids] as [String: Any]]
            }
            let data = try JSONSerialization.data(withJSONObject: rows)
            return FamilyTree(try JSONDecoder().decode([Contact].self, from: data))
        }
        let cycle = try graph([[], [0], [1], [4], [3], []])
        precondition(cycle.frames.count == 6 && cycle.levels >= 3)
        let large = try graph((0..<511).map { $0 == 0 ? [] : [($0-1)/2] })
        precondition(large.levels == 9 && large.frames.count == 511)
        for (i, rect) in large.frames.enumerated() {
            precondition(CGRect(origin: .zero, size: large.size).contains(rect))
            precondition(!large.frames.prefix(i).contains(where: { $0.intersects(rect) }))
        }
        print("PASS family tree")
    }
}
