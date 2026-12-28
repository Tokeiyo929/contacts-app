/// 只为联系人详情索引直接亲属，不计算全家族的布局。
struct FamilyIndex {
    struct Relatives {
        var parents: [Contact] = []
        var spouses: [Contact] = []
        var children: [Contact] = []
        var siblings: [Contact] = []
    }

    private var people: [Contact] = []
    private var byContact: [Int: Int] = [:]
    private var parents: [Int: Set<Int>] = [:]
    private var children: [Int: Set<Int>] = [:]
    private var partners: [Int: Set<Int>] = [:]

    init(_ contacts: [Contact]) {
        // 族记编号只用于解析引用，详情页使用联系人编号。
        var byFamily: [String: Int] = [:]
        for person in contacts {
            guard let key = person.family?.id, byFamily[key] == nil else { continue }
            byFamily[key] = people.count
            byContact[person.id] = people.count
            people.append(person)
        }
        for (index, person) in people.enumerated() {
            guard let family = person.family else { continue }
            for key in family.parents {
                guard let parent = byFamily[key], parent != index else { continue }
                parents[index, default: []].insert(parent)
                children[parent, default: []].insert(index)
            }
            for key in family.spouses {
                guard let spouse = byFamily[key], spouse != index else { continue }
                partners[index, default: []].insert(spouse)
                partners[spouse, default: []].insert(index)
            }
        }
    }

    func relatives(of id: Int) -> Relatives {
        guard let focus = byContact[id] else { return Relatives() }
        let ancestors = parents[focus] ?? []
        let offspring = children[focus] ?? []
        let spouses = partners[focus] ?? []
        let siblings = Set(ancestors.flatMap { children[$0] ?? [] })
            .subtracting(ancestors).subtracting(offspring).subtracting(spouses).subtracting([focus])
        func members(_ indices: Set<Int>) -> [Contact] {
            indices.sorted { a, b in
                let yearA = people[a].birthYear ?? Int.max
                let yearB = people[b].birthYear ?? Int.max
                return (yearA, a) < (yearB, b)
            }.map { people[$0] }
        }
        return Relatives(parents: members(ancestors), spouses: members(spouses),
                         children: members(offspring), siblings: members(siblings))
    }
}
