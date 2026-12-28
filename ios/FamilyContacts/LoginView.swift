import SwiftUI

struct LoginView: View {
    @Environment(DirectoryModel.self) private var model
    @State private var phone = ""
    @State private var code = ""
    @State private var sent = false
    @FocusState private var enteringCode: Bool

    private var number: String? { SMSLogin.number(phone) }

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                Image(systemName: "person.2.circle.fill")
                    .font(.largeTitle)
                    .imageScale(.large)
                    .foregroundStyle(.indigo)
                    .accessibilityHidden(true)
                Text("家庭联系人").font(.largeTitle.bold())
                VStack(spacing: 12) {
                    HStack(spacing: 12) {
                        Text("+86").foregroundStyle(.secondary)
                        Divider().frame(height: 22)
                        TextField("手机号", text: $phone)
                            .keyboardType(.phonePad)
                            .textContentType(.telephoneNumber)
                            .onChange(of: phone) {
                                if let number { phone = String(number.dropFirst(3)) }
                                model.clearLoginError()
                            }
                            .onChange(of: number) { code = ""; sent = false }
                    }
                    .padding()
                    .background(.background, in: .rect(cornerRadius: 14))
                    HStack {
                        TextField("6 位验证码", text: $code)
                            .keyboardType(.numberPad)
                            .textContentType(.oneTimeCode)
                            .focused($enteringCode)
                            .onChange(of: code) {
                                code = String(code.filter { $0.isASCII && $0.isNumber }.prefix(6))
                                model.clearLoginError()
                            }
                        if model.sendingCode {
                            ProgressView().accessibilityLabel("正在发送验证码")
                        } else {
                            TimelineView(.periodic(from: .now, by: 1)) { clock in
                                let wait = max(0, Int(ceil(model.resendAt.timeIntervalSince(clock.date))))
                                Button(wait > 60 ? "稍后再试" : wait > 0 ? "\(wait) 秒后重发" : "获取验证码",
                                       action: sendCode)
                                    .font(.subheadline.weight(.medium))
                                    .disabled(number == nil || wait > 0)
                            }
                        }
                    }
                    .padding()
                    .background(.background, in: .rect(cornerRadius: 14))
                }
                .multilineTextAlignment(.leading)
                if let error = model.error {
                    Text(error).font(.footnote).foregroundStyle(.red)
                } else if sent {
                    Text("验证码已发送，5 分钟内有效。").font(.footnote).foregroundStyle(.secondary)
                }
                Button(action: enter) {
                    Group {
                        if model.signingIn { ProgressView().accessibilityLabel("正在验证") }
                        else { Text("登录").bold() }
                    }
                    .frame(maxWidth: .infinity, minHeight: 30)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(number == nil || !SMSLogin.validCode(code))
                Text("仅限机主手机号登录。会话保存在本机钥匙串中，下次打开时自动登录。")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .tint(.indigo)
            .disabled(model.signingIn || model.sendingCode)
            .multilineTextAlignment(.center)
            .frame(maxWidth: 360)
            .frame(maxWidth: .infinity)
            .padding(28)
        }
        .defaultScrollAnchor(.center)
        .scrollDismissesKeyboard(.interactively)
        .background(Color(uiColor: .systemGroupedBackground))
        .testScreen("login")
    }

    private func sendCode() {
        guard let number else { return }
        sent = false
        code = ""
        Task {
            if await model.sendCode(to: number), self.number == number {
                sent = true
                enteringCode = true
            }
        }
    }

    private func enter() {
        guard let number else { return }
        enteringCode = false
        Task { await model.login(phone: number, code: code) }
    }
}
