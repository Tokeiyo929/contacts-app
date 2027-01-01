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
                            .navigationDestination(for: Int.self) { id in
                                ContactDetail(id: id)
                                    .task { await model.refresh() }
                            }
                    }
                    .sheet(item: $model.editing) { person in
                        RelationshipEditor(person: person, relatives: model.family.relatives(of: person.id))
                            .id(person.id)
                    }
                    .sheet(item: $model.editingProfile) { person in
                        ProfileEditor(person: person, birthday: Birthday(person.birthday),
                                      phoneRows: person.phones.map { PhoneRow(value: $0) })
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
