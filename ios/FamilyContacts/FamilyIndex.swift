/// 详情和联系人排序共用双向的亲子、配偶关系。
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

    func directoryOrder(_ contacts: [Contact]) -> [Contact] {
        guard let me = contacts.first(where: { $0.isSelf }) else {
            return contacts.sorted { $0.id < $1.id }
        }
        // 广度优先遍历。第一次抵达的距离最短，避免重复路径或环路造成重复计数。
        var distances = [me.id: 0]
        var queue: [Int] = byContact[me.id].map { [$0] } ?? []
        var head = 0
        while head < queue.count {
            let index = queue[head]
            head += 1
            let nextDistance = distances[people[index].id, default: 0] + 1
            for links in [parents[index], children[index], partners[index]] {
                guard let links else { continue }
                for neighbor in links {
                    let id = people[neighbor].id
                    guard distances[id] == nil else { continue }
                    distances[id] = nextDistance
                    queue.append(neighbor)
                }
            }
        }
        let siblings = Set(relatives(of: me.id).siblings.map(\.id))
        func rank(_ person: Contact) -> (Int, Int, Int, Int) {
            (distances[person.id] ?? Int.max, siblings.contains(person.id) ? 0 : 1,
             person.birthYear ?? Int.max, person.id)
        }
        return contacts.sorted { rank($0) < rank($1) }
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
