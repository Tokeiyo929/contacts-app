import CoreGraphics
import Foundation

struct FamilyTree {
    static let card = CGSize(width: 118, height: 76)
    struct Edge: Hashable {
        let from: Int
        let to: Int
    }

    let people: [Contact]
    let frames: [CGRect]
    let parents: [Edge]
    let spouses: [Edge]
    let size: CGSize
    let levels: Int

    struct Relatives {
        var parents: [Contact] = []
        var spouses: [Contact] = []
        var children: [Contact] = []
        var siblings: [Contact] = []
    }

    // 与全图共用已经去重的边。详情导航使用联系人编号，不能把族记编号当作联系人编号。
    func relatives(of id: Int) -> Relatives {
        guard let focus = people.firstIndex(where: { $0.id == id }) else { return Relatives() }
        let ancestors = Set(parents.filter { $0.to == focus }.map(\.from))
        let offspring = Set(parents.filter { $0.from == focus }.map(\.to))
        let partners = Set(spouses.compactMap { edge -> Int? in
            if edge.from == focus { return edge.to }
            if edge.to == focus { return edge.from }
            return nil
        })
        let siblings = Set(parents.filter { ancestors.contains($0.from) }.map(\.to))
            .subtracting(ancestors).subtracting(offspring).subtracting(partners).subtracting([focus])
        func members(_ indices: Set<Int>) -> [Contact] {
            indices.sorted { a, b in
                let yearA = people[a].birthYear ?? "9999"
                let yearB = people[b].birthYear ?? "9999"
                return (yearA, a) < (yearB, b)
            }.map { people[$0] }
        }
        return Relatives(parents: members(ancestors), spouses: members(partners),
                         children: members(offspring), siblings: members(siblings))
    }

    private struct Group {
        var members: [Int] = []
        var parents: [Int] = []
        var children: [Int] = []
        var level: Int?
    }

    init(_ contacts: [Contact]) {
        var indices = [String: Int]()
        var members = [Contact]()
        for contact in contacts {
            guard let id = contact.family?.id, indices[id] == nil else { continue }
            indices[id] = members.count
            members.append(contact)
        }
        people = members
        var pairs = Set<Edge>()
        var links = Set<Edge>()
        var partners = Array(repeating: [Int](), count: members.count)
        var hasParent = Set<Int>()
        for (i, person) in members.enumerated() {
            guard let family = person.family else { continue }
            for key in family.parents {
                guard let j = indices[key], i != j else { continue }
                links.insert(Edge(from: j, to: i))
                hasParent.insert(i)
            }
            for key in family.spouses {
                guard let j = indices[key], i != j,
                      pairs.insert(Edge(from: min(i, j), to: max(i, j))).inserted else { continue }
                partners[i].append(j)
                partners[j].append(i)
            }
        }
        spouses = Array(pairs)
        parents = links.sorted { ($0.from, $0.to) < ($1.from, $1.to) }

        // 配偶连通分量共用一个位置块，优先使用有父母记录的成员标记的代数。
        var groups = [Group]()
        var owner = [Int: Int]()
        for i in members.indices where owner[i] == nil {
            var group = Group(members: [i])
            owner[i] = groups.count
            var cursor = 0
            while cursor < group.members.count {
                let person = group.members[cursor]
                for next in partners[person] where owner[next] == nil {
                    group.members.append(next)
                    owner[next] = groups.count
                }
                cursor += 1
            }
            let known = group.members.filter { members[$0].family?.generation != nil }
            if let anchor = known.first(where: hasParent.contains) ?? known.first {
                group.level = members[anchor].family?.generation
            }
            groups.append(group)
        }
        for link in parents {
            guard let a = owner[link.from], let b = owner[link.to], a != b,
                  !groups[a].children.contains(b) else { continue }
            groups[a].children.append(b)
            groups[b].parents.append(a)
        }

        func propagate(_ seeds: [Int]) {
            var queue = seeds
            var cursor = 0
            while cursor < queue.count {
                let i = queue[cursor]
                cursor += 1
                guard let level = groups[i].level else { continue }
                for child in groups[i].children where groups[child].level == nil {
                    groups[child].level = level + 1
                    queue.append(child)
                }
                for parent in groups[i].parents where groups[parent].level == nil {
                    groups[parent].level = level - 1
                    queue.append(parent)
                }
            }
        }
        propagate(groups.indices.filter { groups[$0].level != nil })
        let roots = groups.indices.filter { groups[$0].parents.isEmpty }
        let missing = roots.filter { groups[$0].level == nil }
        for i in missing { groups[i].level = 1 }
        propagate(missing)
        for i in groups.indices where groups[i].level == nil {
            groups[i].level = 1
            propagate([i]) // 没有根的环
        }

        let rows = Set(groups.compactMap(\.level)).sorted()
        levels = rows.count
        let gap: CGFloat = 24
        let step = Self.card.width + gap
        let rowHeight = Self.card.height + 64
        var ends = [Int: CGFloat]()
        var visited = Set<Int>()
        var rects = Array(repeating: CGRect.zero, count: members.count)

        // 后序放置，父母居中于子女上方，各行游标只向右推进。
        func place(_ i: Int) -> CGRect? {
            guard visited.insert(i).inserted, let level = groups[i].level,
                  let row = rows.firstIndex(of: level) else { return nil }
            let group = groups[i]
            var children = CGRect.null
            for child in group.children {
                if let rect = place(child) { children = children.union(rect) }
            }
            let width = CGFloat(group.members.count) * step - gap
            let x = max(ends[row] ?? gap, children.isNull ? gap : children.midX - width / 2)
            let y = gap + CGFloat(row) * rowHeight
            for (offset, index) in group.members.enumerated() {
                rects[index] = CGRect(origin: CGPoint(x: x + CGFloat(offset) * step, y: y), size: Self.card)
            }
            ends[row] = x + width + gap
            return CGRect(x: x, y: y, width: width, height: Self.card.height)
        }
        for i in roots + Array(groups.indices) { _ = place(i) }
        frames = rects
        size = CGSize(width: ends.values.max() ?? 0, height: (rects.map(\.maxY).max() ?? -gap) + gap)
    }
}
