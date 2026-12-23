import SwiftUI

@main
struct FamilyContactsApp: App {
    @State private var model: DirectoryModel
    @Environment(\.scenePhase) private var phase

    init() {
        #if DEBUG
        if TestRun.active {
            _model = State(initialValue: TestRun.model())
            return
        }
        #endif
        _model = State(initialValue: DirectoryModel())
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                if model.signedIn {
                    NavigationStack(path: $model.path) {
                        DirectoryView()
                            .navigationDestination(for: DirectoryModel.Route.self) { route in
                                Group {
                                    switch route {
                                    case .tree: FamilyTreeView()
                                    case .detail(let id): ContactDetail(id: id)
                                    }
                                }
                                .task { await model.refresh() }
                            }
                    }
                } else {
                    LoginView()
                }
            }
            .environment(model)
            .privacySensitive()
            .overlay {
                if phase != .active { Color(uiColor: .systemBackground).ignoresSafeArea() }
            }
            .onChange(of: phase) {
                if phase == .active { Task { await model.refresh() } }
            }
            #if DEBUG
            .task { await TestRun.start(model) }
            #endif
        }
    }
}
