import SwiftUI

struct RelationshipEditor: View {
    @Environment(DirectoryModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let person: Contact
    @State private var draft: RelationshipDraft
    @State private var confirmSave = false
    @State private var confirmDiscard = false
    @State private var problem: String?
    @State private var conflict = false
    @State private var reloading = false

    init(person: Contact, relatives: FamilyIndex.Relatives) {
        self.person = person
        _draft = State(initialValue: RelationshipDraft(relatives))
    }

    var body: some View {
        NavigationStack {
            Form {
                ForEach(RelationshipGroup.allCases) { group in
                    section(group)
                }
                siblings
            }
            .navigationTitle("编辑\(model.relationshipName(person))的关系")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        if draft.changed { confirmDiscard = true } else { dismiss() }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if model.saving || reloading {
                        ProgressView()
                    } else {
                        Button("保存") { confirmSave = true }.disabled(!draft.changed)
                    }
                }
            }
            .alert("保存关系修改？", isPresented: $confirmSave) {
                Button("取消", role: .cancel) {}
                Button("确认保存") { Task { await save() } }
            } message: {
                Text(summary + "\n\n相关家人的资料会同步更新。移除关系会保留联系人。")
            }
            .confirmationDialog("放弃未保存的修改？", isPresented: $confirmDiscard, titleVisibility: .visible) {
                Button("放弃修改", role: .destructive) { dismiss() }
                Button("继续编辑", role: .cancel) {}
            }
            .alert("关系尚未保存", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                if conflict {
                    Button("放弃修改并刷新") { Task { await reload() } }
                }
                Button("返回编辑", role: .cancel) {}
            } message: { Text(problem ?? "") }
            .testScreen("edit-relationships")
        }
        .disabled(model.saving || reloading)
        .interactiveDismissDisabled(draft.changed || model.saving || reloading)
    }

    private func section(_ group: RelationshipGroup) -> some View {
        let members = model.contacts.filter { draft.current[group].contains($0.id) }
        return Section {
            ForEach(members) { contact in
                HStack {
                    PersonLabel(contact: contact)
                    Spacer()
                    Button {
                        draft.current[group].remove(contact.id)
                    } label: {
                        Image(systemName: "minus.circle.fill")
                            .font(.title3).foregroundStyle(.red).frame(width: 44, height: 44)
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("移除\(group.rawValue)关系，\(model.relationshipName(contact))")
                }
            }
            NavigationLink {
                RelativePicker(focus: person.id, group: group, draft: $draft)
            } label: {
                Label("添加\(group.rawValue)", systemImage: "plus.circle.fill").foregroundStyle(.indigo)
            }
        } header: {
            Text("\(group.rawValue) · \(members.count)")
        }
    }

    private var siblings: some View {
        let members = model.family.relatives(of: person.id).siblings
        return Section {
            if !draft.changed {
                ForEach(members) { sibling in
                    Button {
                        model.editing = sibling
                    } label: {
                        HStack {
                            PersonLabel(contact: sibling)
                            Spacer()
                            Text("编辑关系").font(.subheadline).foregroundStyle(.indigo)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            Text("兄弟姐妹由共同的父母确定。请修改本人或对方的父母，保存后会自动更新。")
                .font(.footnote).foregroundStyle(.secondary)
        } header: { Text("兄弟姐妹") }
    }

    private var summary: String {
        var lines: [String] = []
        for group in RelationshipGroup.allCases {
            let before = draft.previous[group], after = draft.current[group]
            for (action, ids) in [("移除", before.subtracting(after)), ("添加", after.subtracting(before))] {
                let names = model.contacts.filter { ids.contains($0.id) }.map { model.relationshipName($0) }
                if !names.isEmpty { lines.append("\(action)\(group.rawValue)　\(names.joined(separator: "、"))") }
            }
        }
        return lines.joined(separator: "\n")
    }

    private func save() async {
        conflict = false
        do {
            try await model.saveRelationships(draft, for: person.id)
        } catch ContactsAPI.Failure.conflict {
            conflict = true
            problem = "其他地方已经修改了联系人或亲属关系。请刷新后重新编辑。"
        } catch ContactsAPI.Failure.rejected(let reason) {
            problem = reason
        } catch {
            problem = "暂时无法确认保存结果。修改已保留，请检查网络后重试。"
        }
    }

    private func reload() async {
        reloading = true
        defer { reloading = false }
        await model.refresh(force: true)
        if let error = model.error {
            problem = error
        } else if model.contacts.contains(where: { $0.id == person.id }) {
            draft = RelationshipDraft(model.family.relatives(of: person.id))
        } else {
            dismiss()
        }
    }
}

private struct RelativePicker: View {
    @Environment(DirectoryModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let focus: Int
    let group: RelationshipGroup
    @Binding var draft: RelationshipDraft
    @State private var search = ""

    var body: some View {
        let query = Contact.normalized(search)
        let people = model.contacts.filter { $0.id != focus && $0.matches(query) }
        List(people) { contact in
            let other = draft.otherGroup(for: contact.id, excluding: group)
            let selected = draft.current[group].contains(contact.id)
            Button {
                if selected { draft.current[group].remove(contact.id) }
                else { draft.current[group].insert(contact.id) }
            } label: {
                HStack {
                    PersonLabel(contact: contact)
                    Spacer()
                    if let other {
                        Text("已选为\(other.rawValue)").font(.caption).foregroundStyle(.secondary)
                    } else {
                        Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                            .font(.title3).foregroundStyle(selected ? Color.indigo : Color.secondary)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(other != nil)
            .accessibilityAddTraits(selected ? .isSelected : [])
        }
        .overlay { if people.isEmpty { ContentUnavailableView.search(text: search) } }
        .navigationTitle("选择\(group.rawValue)")
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "姓名或手机号")
        .toolbar { Button("完成") { dismiss() } }
    }
}

private struct PersonLabel: View {
    @Environment(DirectoryModel.self) private var model
    let contact: Contact

    var body: some View {
        HStack(spacing: 12) {
            Avatar(person: contact, size: 40)
            VStack(alignment: .leading, spacing: 3) {
                Text(model.relationshipName(contact)).font(.headline)
                let info = [contact.gender?.rawValue, contact.birthYear.map { "\($0) 年生" },
                            contact.phone.isEmpty ? nil : contact.phone].compactMap { $0 }
                if !info.isEmpty {
                    Text(info.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .padding(.vertical, 2)
    }
}
