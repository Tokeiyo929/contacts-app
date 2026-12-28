import SwiftUI

/// 只展示与当前联系人直接相连的两代，完整网络仍可从导航栏进入。
struct FamilyPortrait: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let person: Contact
    let profile: FamilyProfile

    private var paired: Bool { profile.spouses.count == 1 && !typeSize.isAccessibilitySize }
    private var focus: CGFloat { paired ? 0.25 : 0.5 }
    private var childOrigin: CGFloat {
        guard paired, let partner = profile.spouses.first?.person?.family?.id,
              profile.children.allSatisfy({ $0.person?.family?.parents.contains(partner) == true })
        else { return focus }
        return 0.5
    }

    var body: some View {
        VStack(spacing: 0) {
            if !profile.parents.isEmpty {
                generation(profile.parents, above: true)
            }
            HStack(spacing: 0) {
                subject.frame(maxWidth: .infinity)
                if paired, let partner = profile.spouses.first {
                    RelativeButton(member: partner, size: 60)
                        .frame(maxWidth: .infinity)
                }
            }
            .overlay(alignment: .top) {
                if paired {
                    Image(systemName: "heart.fill")
                        .font(.footnote).foregroundStyle(.pink)
                        .frame(height: 72).accessibilityHidden(true)
                }
            }
            if !profile.children.isEmpty {
                generation(profile.children, above: false)
            }
            if !paired && !profile.spouses.isEmpty {
                Divider().padding(.vertical, 16)
                RelativeGrid(members: profile.spouses)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 22)
        .frame(maxWidth: .infinity)
        .background {
            LinearGradient(colors: [.indigo.opacity(0.055), .clear], startPoint: .top, endPoint: .bottom)
        }
    }

    private var subject: some View {
        VStack(spacing: 6) {
            Avatar(person: person, size: 72)
                .padding(4)
                .overlay(Circle().strokeBorder(.indigo, lineWidth: 2))
            Text(person.name)
                .font(.title2.bold())
                .multilineTextAlignment(.center)
                .textSelection(.enabled)
            let details = [person.family?.generation.map { "第 \($0) 代" },
                           person.birthYear.map { "\($0) 年生" }].compactMap { $0 }
            if !details.isEmpty {
                Text(details.joined(separator: " · "))
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    @ViewBuilder
    private func generation(_ members: [FamilyProfile.Member], above: Bool) -> some View {
        let compact = members.count <= 3 && !typeSize.isAccessibilitySize
        let fork = KinshipLines(count: compact ? members.count : 1, origin: above ? focus : childOrigin)
            .stroke(.indigo.opacity(0.38), style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
            .frame(height: 24)
            .scaleEffect(x: 1, y: above ? -1 : 1)
            .padding(.vertical, 7)
            .accessibilityHidden(true)
        if !above { fork }
        if compact {
            HStack(alignment: .top, spacing: 0) {
                ForEach(members) { member in
                    RelativeButton(member: member).frame(maxWidth: .infinity)
                }
            }
        } else {
            RelativeGrid(members: members)
        }
        if above { fork }
    }
}

/// 分支沿等宽列的中心对齐。只有全部子女都登记了双方为父母，才从双方中间引线。
private struct KinshipLines: Shape {
    let count: Int
    let origin: CGFloat

    func path(in rect: CGRect) -> Path {
        var path = Path()
        let root = rect.width * origin
        path.move(to: CGPoint(x: root, y: rect.minY))
        path.addLine(to: CGPoint(x: root, y: rect.midY))
        for column in 0..<count {
            let x = (CGFloat(column) + 0.5) * rect.width / CGFloat(count)
            path.move(to: CGPoint(x: root, y: rect.midY))
            path.addLine(to: CGPoint(x: x, y: rect.midY))
            path.addLine(to: CGPoint(x: x, y: rect.maxY))
        }
        return path
    }
}

private struct RelativeGrid: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    let members: [FamilyProfile.Member]

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 150 : 86))],
                  spacing: 18) {
            ForEach(members) { member in RelativeButton(member: member) }
        }
        .padding(.vertical, 6)
    }
}

private struct RelativeButton: View {
    @Environment(DirectoryModel.self) private var model
    let member: FamilyProfile.Member
    var size: CGFloat = 46

    var body: some View {
        if let contact = member.person {
            Button {
                model.path.append(.detail(contact.id))
            } label: {
                label
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(member.role)，\(member.name)")
            .accessibilityHint("查看联系人详情")
        } else {
            label.accessibilityElement(children: .combine)
        }
    }

    private var label: some View {
        VStack(spacing: 5) {
            if let contact = member.person {
                Avatar(person: contact, size: size)
            } else {
                Image(systemName: "person.fill")
                    .foregroundStyle(.secondary)
                    .frame(width: size, height: size)
                    .background(.quaternary, in: Circle())
                    .accessibilityHidden(true)
            }
            HStack(spacing: 3) {
                Text(member.name).font(.subheadline.weight(.semibold))
                    .lineLimit(2).multilineTextAlignment(.center)
                if member.person != nil {
                    Image(systemName: "chevron.right").font(.caption2.bold()).foregroundStyle(.tertiary)
                }
            }
            Text(member.role).font(.caption).foregroundStyle(.secondary)
        }
        .padding(.horizontal, 3)
        .frame(maxWidth: .infinity)
        .contentShape(Rectangle())
    }
}
