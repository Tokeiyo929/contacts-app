import SwiftUI

struct DirectoryView: View {
    @Environment(DirectoryModel.self) private var model

    var body: some View {
        @Bindable var model = model
        let rows = model.filtered
        List {
            if let warning = model.warning { Text(warning).font(.callout) }
            RefreshError()
            if !rows.isEmpty {
                Section {
                    ForEach(rows) { person in
                        NavigationLink(value: person.id) {
                            HStack(spacing: 14) {
                                Avatar(person: person, size: 46)
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(spacing: 8) {
                                        Text(person.name).font(.headline)
                                        if person.isSelf {
                                            Text("我").font(.caption.weight(.medium))
                                                .foregroundStyle(.indigo)
                                                .padding(.horizontal, 7).padding(.vertical, 2)
                                                .background(.indigo.opacity(0.1), in: Capsule())
                                        }
                                    }
                                    if !person.phone.isEmpty {
                                        Text(person.phone).font(.subheadline).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            .padding(.vertical, 3)
                        }
                    }
                } header: {
                    Text(model.search.isEmpty ? "\(rows.count) 人" : "匹配 \(rows.count) 人")
                }
            }
        }
        .overlay {
            if rows.isEmpty && model.error == nil {
                if model.loading { ProgressView("正在加载联系人") }
                else if model.contacts.isEmpty {
                    ContentUnavailableView("暂无联系人", systemImage: "person.2")
                } else {
                    ContentUnavailableView.search(text: model.search)
                }
            }
        }
        .navigationTitle("联系人")
        .searchable(text: $model.search, placement: .navigationBarDrawer(displayMode: .always), prompt: "姓名或手机号")
        .refreshable { await model.refresh(force: true) }
        .task { await model.refresh() }
        .testScreen("directory")
    }
}

struct RefreshError: View {
    @Environment(DirectoryModel.self) private var model

    var body: some View {
        if let error = model.error {
            VStack(spacing: 8) {
                Text(error)
                Button("重试") { Task { await model.refresh(force: true) } }
                    .buttonStyle(.bordered)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
        }
    }
}
