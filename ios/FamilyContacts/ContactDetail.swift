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
                VStack(spacing: 14) {
                    Avatar(person: person, size: 96)
                    Text(person.name)
                        .font(.title.bold())
                        .multilineTextAlignment(.center)
                        .textSelection(.enabled)
                }
                .frame(maxWidth: .infinity)
                .listRowBackground(Color.clear)
                .testScreen("detail-\(id)")
                if !person.phone.isEmpty {
                    Section("手机号") {
                        Text(person.phone).font(.title3).textSelection(.enabled)
                        if let url = person.dialURL {
                            Button("拨打电话", systemImage: "phone.fill") {
                                openURL(url) { accepted in callFailed = !accepted }
                            }
                        }
                        Button(copied ? "已复制" : "复制号码", systemImage: copied ? "checkmark" : "doc.on.doc") {
                            UIPasteboard.general.string = person.phone
                            copied = true
                        }
                    }
                }
                Section {
                    if !person.region.isEmpty { LabeledContent("地区", value: person.region) }
                    if let date = person.added {
                        LabeledContent("添加日期") { Text(date, format: .dateTime.year().month().day()) }
                    }
                    if !person.description.isEmpty { Text(person.description).textSelection(.enabled) }
                }
            } else if model.error == nil {
                ContentUnavailableView("未找到联系人", systemImage: "person.crop.circle.badge.questionmark")
            }
        }
        .navigationTitle("联系人详情")
        .navigationBarTitleDisplayMode(.inline)
        .alert("无法拨号，请检查设备或号码。", isPresented: $callFailed) {}
        .task(id: copied) {
            guard copied else { return }
            try? await Task.sleep(for: .seconds(2))
            copied = false
        }
    }
}
