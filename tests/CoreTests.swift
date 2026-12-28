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
        precondition(tree.relatives(of: 0).parents.map(\.id) == [2])
        precondition(tree.relatives(of: 1).spouses.map(\.id) == [0])
        precondition(tree.relatives(of: 3).parents.isEmpty)
        precondition(tree.relatives(of: 5).children.isEmpty)
        try checkFamilyProfile()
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

    static func checkFamilyProfile() throws {
        let data = #"""
        [
          {"id":10,"name":"林晓","description":"喜欢登山。\n父亲：林海，母亲：周兰，配偶：陈云","tags":{"zid":30,"pa":[20,21,20],"sp":[32]}},
          {"id":11,"name":"周兰","tags":{"zid":21}},
          {"id":12,"name":"林海","tags":{"zid":20}},
          {"id":13,"name":"林海","tags":{"zid":90}},
          {"id":14,"name":"陈云","tags":{"zid":32}},
          {"id":15,"name":"林安","description":"族记·女 生于 2010","tags":{"zid":40,"pa":[30,32]}},
          {"id":16,"name":"林宁","description":"生于 2007","tags":{"zid":41,"pa":[30]}},
          {"id":17,"name":"林和","tags":{"zid":31,"pa":[21,20]}},
          {"id":18,"name":"周舟","tags":{"zid":33,"pa":[21]}},
          {"id":19,"name":"林星","description":"父亲是林海；母亲：周兰\n春节和母亲一起旅行。"}
        ]
        """#
        let people = try JSONDecoder().decode([Contact].self, from: Data(data.utf8))
        let tree = FamilyTree(people)
        let focus = FamilyProfile(people[0], relatives: tree.relatives(of: 10))
        precondition(focus.parents.map(\.role) == ["母亲", "父亲"])
        precondition(focus.parents.compactMap { $0.person?.id } == [11, 12])
        precondition(focus.children.map(\.name) == ["林宁", "林安"])
        precondition(focus.children.map(\.role) == ["子女", "女儿"])
        precondition(focus.spouses.first?.person?.id == 14)
        precondition(focus.siblings.compactMap { $0.person?.id } == [17, 18])
        precondition(focus.notes == "喜欢登山。" && focus.original == people[0].description)
        let legacy = FamilyProfile(people[9], relatives: tree.relatives(of: 19))
        precondition(legacy.parents.map(\.name) == ["林海", "周兰"])
        precondition(legacy.parents.allSatisfy { $0.person == nil })
        precondition(legacy.notes == "春节和母亲一起旅行。")
        print("PASS family profile")
    }
}
