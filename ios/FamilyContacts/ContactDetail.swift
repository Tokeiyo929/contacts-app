import SwiftUI

struct ContactDetail: View {
    @Environment(DirectoryModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var copiedNumber: String?
    @State private var callFailed = false
    let id: Int

    var body: some View {
        List {
            RefreshError()
            if let person = model.contacts.first(where: { $0.id == id }) {
                let profile = FamilyProfile(relatives: model.family.relatives(of: id))
                Section {
                    FamilyPortrait(person: person, profile: profile)
                        .listRowInsets(EdgeInsets())
                        .testScreen("detail-\(id)")
                    Button { model.editingProfile = person } label: {
                        HStack {
                            Text("生日").foregroundStyle(.primary)
                            Spacer()
                            Text(person.birthday.isEmpty ? "添加生日" : Birthday(person.birthday).label)
                            Image(systemName: "pencil")
                        }
                    }
                    .disabled(model.loading || model.saving)
                    ForEach(person.phones.indices, id: \.self) { index in
                        phoneRow(person.phones[index])
                    }
                    Button(person.phones.isEmpty ? "添加号码" : "编辑号码", systemImage: "pencil") {
                        model.editingProfile = person
                    }
                    .disabled(model.loading || model.saving)
                }
                if !profile.siblings.isEmpty {
                    Section("兄弟姐妹 · \(profile.siblings.count)") {
                        ForEach(profile.siblings) { member in
                            let sibling = member.person
                            NavigationLink(value: sibling.id) {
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
                        }
                    }
                }
                Section {
                    if !person.courtesyName.isEmpty { LabeledContent("字", value: person.courtesyName) }
                    if !person.region.isEmpty { LabeledContent("地区", value: person.region) }
                    if !person.notes.isEmpty { Text(person.notes).textSelection(.enabled) }
                }
            } else if model.error == nil {
                ContentUnavailableView("未找到联系人", systemImage: "person.crop.circle.badge.questionmark")
            }
        }
        .listSectionSpacing(16)
        .navigationTitle("联系人详情")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let person = model.contacts.first(where: { $0.id == id }) {
                Button("编辑关系") { model.editing = person }
                    .disabled(model.loading || model.saving)
            }
        }
        .alert("无法拨号，请检查设备或号码。", isPresented: $callFailed) {}
        .task(id: copiedNumber) {
            guard copiedNumber != nil else { return }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { copiedNumber = nil }
        }
    }

    private func phoneRow(_ number: String) -> some View {
        let copied = copiedNumber == number
        return HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 3) {
                Text(copied ? "已复制" : "手机号").font(.caption).foregroundStyle(.secondary)
                Text(number).font(.body.monospacedDigit()).textSelection(.enabled)
            }
            Spacer(minLength: 0)
            Button(copied ? "已复制" : "复制号码", systemImage: copied ? "checkmark" : "doc.on.doc") {
                UIPasteboard.general.string = number
                copiedNumber = number
            }
            .buttonStyle(.bordered)
            if let url = Contact.dialURL(for: number) {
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

struct ProfileEditor: View {
    let person: Contact
    @State var birthday: Birthday
    @State var phoneRows: [PhoneRow]
    @Environment(DirectoryModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var failure: String?

    private var phones: [String] { PersonProfile.cleanPhones(phoneRows.map(\.value)) }
    private var phoneProblem: String? { phones == person.phones ? nil : PersonProfile.phoneProblem(phones) }
    private var changed: Bool { birthday.value != person.birthday || phones != person.phones }

    var body: some View {
        NavigationStack {
            Form {
                PersonFields(birthday: $birthday, phoneRows: $phoneRows, phoneProblem: phoneProblem)
                if let failure { Text(failure).foregroundStyle(.red) }
            }
            .scrollDismissesKeyboard(.interactively)
            .disabled(model.saving)
            .onChange(of: birthday) { failure = nil }
            .onChange(of: phoneRows) { failure = nil }
            .navigationTitle(person.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }.disabled(model.saving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    if model.saving { ProgressView() }
                    else {
                        Button("保存") { Task { await save() } }
                            .disabled(!changed || birthday.problem != nil || phoneProblem != nil)
                    }
                }
            }
        }
        .interactiveDismissDisabled(model.saving)
        .testScreen("profile-editor")
    }

    private func save() async {
        failure = nil
        do {
            try await model.saveProfile(person, phones: phones, birthday: birthday.value)
        } catch ContactsAPI.Failure.conflict {
            failure = "未找到联系人，请刷新后重试。"
        } catch ContactsAPI.Failure.rejected(let message) {
            failure = message
        } catch {
            failure = "未能保存，请检查网络后重试。"
        }
    }
}
