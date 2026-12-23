import SwiftUI

struct Avatar: View {
    @Environment(DirectoryModel.self) private var model
    let person: Contact
    let size: CGFloat
    @State private var photo: UIImage?
    private static let colors: [Color] = [.indigo, .teal, .purple, .orange, .pink, .blue]

    var body: some View {
        let tint = Self.colors[Int(person.id.magnitude % UInt(Self.colors.count))]
        ZStack {
            Circle().fill(tint.opacity(0.18))
            if let photo {
                Image(uiImage: photo).resizable().scaledToFill()
            } else {
                Text(String(person.name.prefix(1)).uppercased())
                    .font(size > 50 ? .largeTitle.bold() : .headline)
                    .minimumScaleFactor(0.6)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
        .task(id: person.avatar) {
            photo = nil
            guard let url = person.avatar,
                  let (data, _) = try? await model.api.session.data(from: url),
                  let image = UIImage(data: data) else { return }
            let thumbnail = await image.byPreparingThumbnail(ofSize: CGSize(width: 300, height: 300))
            if !Task.isCancelled { photo = thumbnail }
        }
    }
}
