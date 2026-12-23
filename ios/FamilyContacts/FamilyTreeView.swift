import SwiftUI

struct FamilyTreeView: View {
    @Environment(DirectoryModel.self) private var model
    @State private var command: ZoomCommand?

    var body: some View {
        VStack(spacing: 0) {
            RefreshError()
            if !model.tree.people.isEmpty {
                TreeMap(tree: model.tree, command: command) { id in model.path.append(.detail(id)) }
                    .testScreen("tree")
                HStack {
                    Button("缩小", systemImage: "minus.magnifyingglass") { command = ZoomCommand(factor: 0.67) }
                    Spacer()
                    Button("全览") { command = ZoomCommand(factor: nil) }.labelStyle(.titleOnly)
                    Spacer()
                    Button("放大", systemImage: "plus.magnifyingglass") { command = ZoomCommand(factor: 1.5) }
                }
                .labelStyle(.iconOnly)
                .buttonStyle(.bordered)
                .controlSize(.large)
                .padding()
            } else if model.loading {
                ProgressView("正在加载家谱")
            } else if model.error == nil {
                ContentUnavailableView("暂无家谱记录", systemImage: "person.3")
            }
        }
        .navigationTitle("家谱 · \(model.tree.people.count) 人 · \(model.tree.levels) 代")
        .navigationBarTitleDisplayMode(.inline)
    }
}

private struct ZoomCommand: Identifiable {
    let id = UUID()
    let factor: CGFloat?
}

// UIScrollView 负责双指焦点、惯性和从缩放到拖动的手势衔接。
private struct TreeMap: UIViewRepresentable {
    let tree: FamilyTree
    let command: ZoomCommand?
    let select: (Int) -> Void

    func makeUIView(context: Context) -> TreeScrollView { TreeScrollView() }

    func updateUIView(_ view: TreeScrollView, context: Context) {
        view.select = select
        if view.people != tree.people { view.drawTree(tree) }
        if let command, view.lastCommand != command.id {
            view.lastCommand = command.id
            view.zoom(factor: command.factor)
        }
    }
}

private final class TreeScrollView: UIScrollView, UIScrollViewDelegate {
    private let canvas = UIView()
    private var viewport = CGSize.zero
    var people = [Contact]()
    var select: ((Int) -> Void)?
    var lastCommand: UUID?

    func drawTree(_ tree: FamilyTree) {
        delegate = self
        contentInsetAdjustmentBehavior = .never
        backgroundColor = .systemGroupedBackground
        maximumZoomScale = 3
        zoomScale = 1
        people = tree.people
        canvas.subviews.forEach { $0.removeFromSuperview() }
        canvas.layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        canvas.frame = CGRect(origin: .zero, size: tree.size)
        if canvas.superview == nil { addSubview(canvas) }
        contentSize = tree.size
        let path = UIBezierPath()
        for edge in tree.parents {
            let a = tree.frames[edge.from], b = tree.frames[edge.to]
            let mid = (a.maxY + b.minY) / 2
            path.move(to: CGPoint(x: a.midX, y: a.maxY))
            path.addLine(to: CGPoint(x: a.midX, y: mid))
            path.addLine(to: CGPoint(x: b.midX, y: mid))
            path.addLine(to: CGPoint(x: b.midX, y: b.minY))
        }
        for edge in tree.spouses {
            let a = tree.frames[edge.from], b = tree.frames[edge.to]
            path.move(to: CGPoint(x: a.midX, y: a.midY))
            path.addLine(to: CGPoint(x: b.midX, y: b.midY))
        }
        let lines = CAShapeLayer()
        lines.path = path.cgPath
        lines.fillColor = nil
        lines.strokeColor = UIColor.systemGray.cgColor
        lines.lineWidth = 2
        canvas.layer.addSublayer(lines)

        for (i, person) in people.enumerated() {
            var style = UIButton.Configuration.filled()
            style.baseBackgroundColor = .secondarySystemGroupedBackground
            style.baseForegroundColor = .label
            style.title = person.name
            style.titleLineBreakMode = .byTruncatingTail
            style.subtitle = person.birthYear
            style.titleAlignment = .center
            style.titlePadding = 5
            style.contentInsets = .init(top: 6, leading: 6, bottom: 6, trailing: 6)
            style.background.strokeColor = .systemIndigo
            style.background.strokeWidth = 1.5
            let button = UIButton(configuration: style, primaryAction: UIAction { [weak self] _ in
                guard let self else { return }
                if self.zoomScale < 0.6 && !UIAccessibility.isVoiceOverRunning {
                    self.zoom(factor: 1 / self.zoomScale, around: tree.frames[i].centerPoint)
                } else {
                    self.select?(person.id)
                }
            })
            button.frame = tree.frames[i]
            button.accessibilityLabel = [person.name, person.birthYear].compactMap { $0 }.joined(separator: "，")
            canvas.addSubview(button)
        }
        viewport = .zero
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width > 0, bounds.height > 0, canvas.bounds.width > 0, viewport != bounds.size else { return }
        viewport = bounds.size
        minimumZoomScale = min(1, bounds.width / canvas.bounds.width, bounds.height / canvas.bounds.height)
        setZoomScale(minimumZoomScale, animated: false)
        centerTree()
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { canvas }
    func scrollViewDidZoom(_ scrollView: UIScrollView) { centerTree() }

    private func centerTree() {
        let x = max(0, (bounds.width - canvas.frame.width) / 2)
        let y = max(0, (bounds.height - canvas.frame.height) / 2)
        contentInset = UIEdgeInsets(top: y, left: x, bottom: y, right: x)
    }

    func zoom(factor: CGFloat?, around point: CGPoint? = nil) {
        let animated = !UIAccessibility.isReduceMotionEnabled
        guard let factor else {
            setZoomScale(minimumZoomScale, animated: animated)
            return
        }
        let scale = min(maximumZoomScale, max(minimumZoomScale, zoomScale * factor))
        let center = point ?? convert(bounds.centerPoint, to: canvas)
        let w = bounds.width / scale, h = bounds.height / scale
        zoom(to: CGRect(x: center.x - w / 2, y: center.y - h / 2, width: w, height: h), animated: animated)
    }
}

private extension CGRect {
    var centerPoint: CGPoint { CGPoint(x: midX, y: midY) }
}
