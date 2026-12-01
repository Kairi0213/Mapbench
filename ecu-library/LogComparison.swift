import SwiftUI

struct LogChoice: Identifiable {
    let log: ECULog
    let label: String
    let url: URL
    var id: UUID { log.id }
}

struct LogSeries {
    let header: [String]
    let rows: [[String]]

    init(_ preview: LogPreview) {
        header = (preview.rows.first ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        rows = Array(preview.rows.dropFirst())
    }

    static func number(_ string: String) -> Double? {
        let value = string.trimmingCharacters(in: .whitespacesAndNewlines)
        let parsed = Double(value) ?? Double(value.replacingOccurrences(of: ",", with: "."))
        return parsed?.isFinite == true ? parsed : nil
    }

    func numericChannels() -> [String] {
        header.enumerated().compactMap { index, name in
            guard !name.isEmpty, header.filter({ $0.caseInsensitiveCompare(name) == .orderedSame }).count == 1,
                  rows.contains(where: { $0.indices.contains(index) && Self.number($0[index]) != nil })
            else { return nil }
            return name
        }
    }

    func points(x: String, y: String) -> [CGPoint] {
        guard let xi = header.firstIndex(where: { $0.caseInsensitiveCompare(x) == .orderedSame }),
              let yi = header.firstIndex(where: { $0.caseInsensitiveCompare(y) == .orderedSame })
        else { return [] }
        return rows.compactMap { row in
            guard row.indices.contains(xi), row.indices.contains(yi),
                  let x = Self.number(row[xi]), let y = Self.number(row[yi])
            else { return nil }
            return CGPoint(x: x, y: y)
        }
    }
}

struct LogComparison: View {
    let choices: [LogChoice]
    @Environment(\.dismiss) private var dismiss
    @State private var left: UUID?
    @State private var right: UUID?
    @State private var x = ""
    @State private var y = ""
    @State private var alignStarts = true
    @State private var a: LogSeries?
    @State private var b: LogSeries?
    @State private var limited = false
    @State private var issue: String?

    private var channels: [String] {
        guard let a, let b else { return [] }
        let other = Set(b.numericChannels().map { $0.lowercased() })
        return a.numericChannels().filter { other.contains($0.lowercased()) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Compare Logs").font(.title2.weight(.semibold))
                Spacer()
                Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
            }
            HStack {
                logPicker("Before", selection: $left)
                logPicker("After", selection: $right)
            }
            if channels.count >= 2 {
                HStack {
                    Picker("Horizontal", selection: $x) {
                        ForEach(channels.filter { $0 != y }, id: \.self) { Text($0).tag($0) }
                    }
                    Picker("Signal", selection: $y) {
                        ForEach(channels.filter { $0 != x }, id: \.self) { Text($0).tag($0) }
                    }
                }
                if x.localizedCaseInsensitiveContains("time") {
                    Toggle("Align time to the start of each log", isOn: $alignStarts).font(.caption)
                }
                let before = plotPoints(a), after = plotPoints(b)
                if before.count > 1, after.count > 1 { plot(before,after) }
                else { empty("Choose channels with at least two valid readings in each log.") }
                if limited { Text("Large logs are plotted from their preview window.").foregroundStyle(.secondary) }
                HStack {
                    Label("Before", systemImage: "circle.fill").foregroundStyle(.orange)
                    Label("After", systemImage: "circle.fill").foregroundStyle(.cyan)
                }
                .font(.caption)
            } else {
                empty(issue ?? "Choose two logs with a shared numeric axis and signal.")
            }
        }
        .padding(18)
        .frame(width: 780, height: 480)
        .onAppear {
            left = choices.first?.id
            right = choices.dropFirst().first?.id
            load()
        }
        .onChange(of: left) { _ in load() }
        .onChange(of: right) { _ in load() }
    }

    private func logPicker(_ label: String, selection: Binding<UUID?>) -> some View {
        Picker(label, selection: selection) {
            Text("Choose a log").tag(nil as UUID?)
            ForEach(choices) { choice in Text(choice.label).tag(Optional(choice.id)) }
        }
        .frame(maxWidth: .infinity)
    }

    private func empty(_ message: String) -> some View {
        Text(message).foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func load() {
        a = nil; b = nil; issue = nil; limited = false
        guard left != right else { issue = "Choose two different logs."; return }
        guard let first = choices.first(where: { $0.id == left }),
              let second = choices.first(where: { $0.id == right }) else { return }
        do {
            let one = try LogPreview(url: first.url, filename: first.log.filename)
            let two = try LogPreview(url: second.url, filename: second.log.filename)
            a = LogSeries(one)
            b = LogSeries(two)
            limited = one.limitedBytes || one.limitedRows || two.limitedBytes || two.limitedRows
            let common = channels
            guard common.count >= 2 else { return }
            if !common.contains(x) {
                x = common.first { $0.localizedCaseInsensitiveContains("time") } ??
                    common.first { $0.localizedCaseInsensitiveContains("rpm") } ?? common[0]
            }
            if !common.contains(y) || y == x { y = common.first { $0 != x } ?? "" }
        } catch { issue = error.localizedDescription }
    }

    private func plotPoints(_ series: LogSeries?) -> [CGPoint] {
        let points = series?.points(x: x, y: y) ?? []
        guard alignStarts, x.localizedCaseInsensitiveContains("time"), let first = points.first else { return points }
        return points.map { CGPoint(x: $0.x - first.x, y: $0.y) }
    }

    private func plot(_ before: [CGPoint], _ after: [CGPoint]) -> some View {
        let all = before + after
        let minX = all.map(\.x).min() ?? 0, maxX = all.map(\.x).max() ?? 0
        let minY = all.map(\.y).min() ?? 0, maxY = all.map(\.y).max() ?? 0
        return VStack(spacing: 5) {
            HStack {
                Text(y)
                Spacer()
                Text("\(minY.formatted()) – \(maxY.formatted())")
            }.font(.caption)
            Canvas { context, size in
                let pad: CGFloat = 5
                let width = max(1, size.width - pad * 2), height = max(1, size.height - pad * 2)
                for index in 0...4 {
                    let line = pad + height * CGFloat(index) / 4
                    var grid = Path()
                    grid.move(to: CGPoint(x: pad, y: line))
                    grid.addLine(to: CGPoint(x: size.width - pad, y: line))
                    context.stroke(grid, with: .color(.gray.opacity(0.35)), lineWidth: 1)
                }
                func trace(_ points: [CGPoint], color: Color) {
                    var path = Path()
                    for (index, point) in points.enumerated() {
                        let dx = maxX == minX ? 0.5 : (point.x - minX) / (maxX - minX)
                        let dy = maxY == minY ? 0.5 : (point.y - minY) / (maxY - minY)
                        let loc = CGPoint(x: pad + dx * width, y: pad + (1 - dy) * height)
                        if index == 0 { path.move(to: loc) } else { path.addLine(to: loc) }
                    }
                    context.stroke(path, with: .color(color), lineWidth: 1.5)
                }
                trace(before,color: .orange)
                trace(after,color: .cyan)
            }
            .background(Color.black.opacity(0.25))
            .accessibilityLabel("Before and after traces for " + y)
            HStack {
                Text(minX.formatted())
                Spacer()
                Text(x)
                Spacer()
                Text(maxX.formatted())
            }.font(.caption)
        }
    }
}
