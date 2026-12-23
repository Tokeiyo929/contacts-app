import SwiftUI

struct LoginView: View {
    @Environment(DirectoryModel.self) private var model
    @State private var pin = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image(systemName: "person.2.circle.fill")
                    .font(.largeTitle)
                    .imageScale(.large)
                    .foregroundStyle(.indigo)
                    .accessibilityHidden(true)
                Text("家庭联系人").font(.largeTitle.bold())
                SecureField("访问密码", text: $pin)
                    .textContentType(.password)
                    .submitLabel(.go)
                    .onSubmit(enter)
                    .padding()
                    .background(.background, in: .rect(cornerRadius: 14))
                if let error = model.error {
                    Text(error).foregroundStyle(.red)
                }
                Button(action: enter) {
                    Group {
                        if model.signingIn { ProgressView().accessibilityLabel("正在验证") }
                        else { Text("进入").bold() }
                    }
                    .frame(maxWidth: .infinity, minHeight: 30)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .tint(.indigo)
                .disabled(pin.isEmpty)
                Text("密码保存在本机钥匙串中。点按联系人列表的锁定按钮可清除密码。")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .disabled(model.signingIn)
            .multilineTextAlignment(.center)
            .frame(maxWidth: 360)
            .frame(maxWidth: .infinity)
            .padding(28)
        }
        .defaultScrollAnchor(.center)
        .background(Color(uiColor: .systemGroupedBackground))
        .testScreen("login")
    }

    private func enter() {
        let input = pin
        Task { await model.login(input) }
    }
}
