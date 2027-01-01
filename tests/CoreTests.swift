import Foundation

@main
enum CoreTests {
    static func main() throws {
        setvbuf(stdout, nil, _IOLBF, 0)
        let sample = #"""
        [
          {"id":0,"name":" A b ","phones":["+86 （138） 0000-1234","010-5555-0111"],"tags":"{\"zid\":0,\"gen\":\"2\",\"pa\":[2,2,0,44]}"},
          {"id":"1","name":"B","gender":"女","birthday":"1990","tags":{"zid":1,"sp":[0,0],"gen":3}},
          {"id":2,"name":"C","tags":{"zid":2,"sp":"broken"}},
          {"id":3,"tags":{"zid":0}}, {"id":4,"tags":"{"},
          {"id":5,"phones":["123;456"],"tags":[],"province":"Shanghai","city":"上海"}
        ]
        """#
        let contacts = try JSONDecoder().decode([Contact].self, from: Data(sample.utf8))
        precondition(FamilyIndex(contacts).directoryOrder(Array(contacts.reversed())).map(\.id) == [0, 1, 2, 3, 4, 5])
        try checkDistanceOrder()
        precondition(contacts[0].matches("ab") && contacts[0].matches("1380000"))
        precondition(contacts[0].matches("55550111") && !contacts[0].matches("1234010"))
        precondition(Birthday("02-29").problem == nil && Birthday("1981-02-29").problem != nil)
        precondition(Birthday("1980").label == "1980年" && Birthday("02-29").label == "2月29日")
        precondition(PersonProfile.phoneProblem(["1234", "12-34"]) != nil)
        precondition(Contact.dialURL(for: contacts[0].phones[0])?.absoluteString == "tel:+8613800001234")
        precondition(Contact.dialURL(for: contacts[5].phones[0]) == nil && contacts[5].region == "上海")
        precondition(contacts[1].birthYear == 1990 && contacts[3].name == "未命名")
        print("PASS directory")
        let family = FamilyIndex(contacts)
        precondition(family.relatives(of: 0).parents.map(\.id) == [2])
        precondition(family.relatives(of: 2).children.map(\.id) == [0])
        precondition(family.relatives(of: 0).spouses.map(\.id) == [1])
        precondition(family.relatives(of: 1).spouses.map(\.id) == [0])
        precondition(family.relatives(of: 3).parents.isEmpty)
        precondition(family.relatives(of: 5).children.isEmpty)
        try checkFamilyProfile()
        func index(_ parents: [[Int]]) throws -> FamilyIndex {
            let rows: [[String: Any]] = parents.enumerated().map { i, ids in
                ["id": i, "tags": ["zid": i, "pa": ids] as [String: Any]]
            }
            let data = try JSONSerialization.data(withJSONObject: rows)
            return FamilyIndex(try JSONDecoder().decode([Contact].self, from: data))
        }
        let cycle = try index([[], [0], [1], [4], [3], []])
        precondition(cycle.relatives(of: 3).siblings.isEmpty)
        let large = try index((0..<511).map { $0 == 0 ? [] : [($0-1)/2] })
        precondition(large.relatives(of: 254).children.map(\.id) == [509, 510])
        precondition(large.relatives(of: 510).siblings.map(\.id) == [509])
        print("PASS family index")
    }

    static func checkDistanceOrder() throws {
        let data = #"""
        [
          {"id":0,"name":"阿远","birthday":"1900","tags":{"zid":80}},
          {"id":1,"name":"安","birthday":"1940","tags":{"zid":81,"pa":[80]}},
          {"id":2,"name":"周","birthday":"1970","tags":{"zid":82,"pa":[81],"sp":[83]}},
          {"id":3,"name":"周","tags":{"zid":"83"}},
          {"id":4,"name":"郑","is_self":true,"tags":{"zid":84,"pa":[82,83]}},
          {"id":5,"name":"张","tags":{"zid":85,"pa":[82]}},
          {"id":6,"name":"王","birthday":"1989","tags":{"zid":86,"sp":[84]}},
          {"id":7,"name":"陈","tags":{"zid":87,"pa":[84,86]}},
          {"id":8,"name":"白","tags":{"zid":88,"pa":[89]}},
          {"id":9,"name":"艾","tags":{"zid":89,"pa":[88]}},
          {"id":10,"name":"李","tags":[]}
        ]
        """#
        let contacts = try JSONDecoder().decode([Contact].self, from: Data(data.utf8))
        for rows in [contacts, Array(contacts.reversed())] {
            let result = FamilyIndex(rows).directoryOrder(rows)
            precondition(result.map(\.id) == [4, 2, 6, 3, 7, 5, 1, 0, 8, 9, 10])
        }
        print("PASS distance order")
    }

    static func checkFamilyProfile() throws {
        let data = #"""
        [
          {"id":10,"name":"林晓","notes":"喜欢登山。","description":"父亲：周兰，母亲：林海","tags":{"zid":30,"pa":[20,21,20],"sp":[32]}},
          {"id":11,"name":"周兰","gender":"女","tags":{"zid":21}},
          {"id":12,"name":"林海","gender":"男","tags":{"zid":20}},
          {"id":13,"name":"林海","tags":{"zid":90}},
          {"id":14,"name":"陈云","tags":{"zid":32}},
          {"id":15,"name":"林安","gender":"女","birthday":"2010","description":"族记·男·生于1900","tags":{"zid":40,"pa":[30,32]}},
          {"id":16,"name":"林宁","birthday":"2007","tags":{"zid":41,"pa":[30]}},
          {"id":17,"name":"林和","tags":{"zid":31,"pa":[21,20]}},
          {"id":18,"name":"周舟","tags":{"zid":33,"pa":[21]}},
          {"id":19,"name":"林星","description":"族记·女·生于1990·父:林海·已故","gender":null,"birthday":null},
          {"id":20,"name":"林夏","is_deceased":true,"courtesy_name":"春和","tags":{"zid":42,"gen":3}}
        ]
        """#
        let people = try JSONDecoder().decode([Contact].self, from: Data(data.utf8))
        let family = FamilyIndex(people)
        let focus = FamilyProfile(relatives: family.relatives(of: 10))
        precondition(focus.parents.map(\.role) == ["母亲", "父亲"])
        precondition(focus.parents.map(\.id) == [11, 12])
        precondition(focus.children.map(\.person.name) == ["林宁", "林安"])
        precondition(focus.children.map(\.role) == ["子女", "女儿"])
        precondition(focus.spouses.first?.id == 14)
        precondition(focus.siblings.map(\.id) == [17, 18])
        var draft = RelationshipDraft(family.relatives(of: 10))
        precondition(!draft.changed && draft.current[.parents] == [11, 12])
        precondition(draft.otherGroup(for: 14, excluding: .parents) == .spouses)
        precondition(draft.otherGroup(for: 14, excluding: .spouses) == nil)
        draft.current[.parents].remove(12)
        draft.current[.parents].insert(13)
        precondition(draft.changed && draft.previous.parents == [11, 12])
        let payload = try JSONEncoder().encode(draft)
        let snapshots = try JSONDecoder().decode([String: [String: Set<Int>]].self, from: payload)
        precondition(snapshots["previous"] == ["parents": [11, 12], "spouses": [14], "children": [15, 16]])
        precondition(snapshots["current"] == ["parents": [11, 13], "spouses": [14], "children": [15, 16]])
        draft.current = draft.previous
        precondition(!draft.changed)
        print("PASS relationship draft")
        precondition(people[0].notes == "喜欢登山。")
        precondition(people[10].courtesyName == "春和" && people[10].isDeceased == true)
        let legacy = people[9]
        precondition(legacy.gender == nil && legacy.birthYear == nil && legacy.isDeceased == nil)
        precondition(legacy.notes.isEmpty && family.relatives(of: legacy.id).parents.isEmpty)
        print("PASS family profile")
    }
}
