import SwiftUI

struct ContactDetail: View {
    @Environment(DirectoryModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var copied = false
    @State private var callFailed = false
    let id: Int

    var body: some View {
        List {
            RefreshError()
            if let person = model.contacts.first(where: { $0.id == id }) {
                let profile = FamilyProfile(person, relatives: model.tree.relatives(of: id))
                Section {
                    FamilyPortrait(person: person, profile: profile)
                        .listRowInsets(EdgeInsets())
                        .testScreen("detail-\(id)")
                    if !person.phone.isEmpty { phoneRow(person) }
                }
                if !profile.siblings.isEmpty {
                    Section("兄弟姐妹 · \(profile.siblings.count)") {
                        ForEach(profile.siblings) { member in
                            if let sibling = member.person {
                                NavigationLink(value: DirectoryModel.Route.detail(sibling.id)) {
                                    HStack(spacing: 12) {
                                        Avatar(person: sibling, size: 44)
                                        VStack(alignment: .leading, spacing: 3) {
                                            Text(sibling.name).font(.headline).fixedSize(horizontal: false, vertical: true)
                                            let info = [member.role == "兄弟姐妹" ? nil : member.role,
                                                        sibling.birthYear.map { "\($0) 年生" }].compactMap { $0 }
                                            if !info.isEmpty {
                                                Text(info.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                                            }
                                        }
                                    }
                                    .padding(.vertical, 4)
                                }
                            } else {
                                Label(member.name, systemImage: "person.crop.circle")
                            }
                        }
                    }
                }
                Section {
                    if !person.region.isEmpty { LabeledContent("地区", value: person.region) }
                    if let date = person.added {
                        LabeledContent("添加日期") { Text(date, format: .dateTime.year().month().day()) }
                    }
                    if !profile.notes.isEmpty { Text(profile.notes).textSelection(.enabled) }
                    if let original = profile.original {
                        DisclosureGroup("原始资料") {
                            Text(original).font(.callout).foregroundStyle(.secondary).textSelection(.enabled)
                        }
                    }
                }
            } else if model.error == nil {
                ContentUnavailableView("未找到联系人", systemImage: "person.crop.circle.badge.questionmark")
            }
        }
        .listSectionSpacing(16)
        .navigationTitle("联系人详情")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if model.tree.people.contains(where: { $0.id == id }) {
                Button("家谱", systemImage: "point.3.connected.trianglepath.dotted") {
                    model.path.append(.tree)
                }
                .labelStyle(.titleAndIcon)
            }
        }
        .alert("无法拨号，请检查设备或号码。", isPresented: $callFailed) {}
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }

    private func phoneRow(_ person: Contact) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 3) {
                Text(copied ? "已复制" : "手机号").font(.caption).foregroundStyle(.secondary)
                Text(person.phone).font(.body.monospacedDigit()).textSelection(.enabled)
            }
            Spacer(minLength: 0)
            Button(copied ? "已复制" : "复制号码", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = person.phone
                copied = true
            }
            .buttonStyle(.bordered)
            if let url = person.dialURL {
                Button("拨打电话", systemImage: "phone.fill") {
                    openURL(url) { accepted in callFailed = !accepted }
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .labelStyle(.iconOnly)
        .buttonBorderShape(.circle)
        .controlSize(.large)
        .tint(.indigo)
        .padding(.vertical, 4)
    }
}
