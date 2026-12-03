import SwiftUI
import AppKit
import UniformTypeIdentifiers

private let accent = Color(red: 0.94, green: 0.70, blue: 0.40)
private let libraryBackground = Color(red: 0.10, green: 0.10, blue: 0.11)
private let sidebar = Color(red: 0.13, green: 0.13, blue: 0.14)
private let card = Color(red: 0.16, green: 0.16, blue: 0.17)
private let muted = Color(white: 0.68)

final class ECULibraryApplicationDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

@main
struct ECULibraryApp: App {
    @NSApplicationDelegateAdaptor(ECULibraryApplicationDelegate.self) private var appDelegate

    private let store: Result<LibraryStore, Error> = Result {
        try LibraryStore(folder: LibraryStore.standardFolder())
    }

    var body: some Scene {
        WindowGroup("ECU File Library") {
            switch store {
            case .success(let library): LibraryView(store: library)
            case .failure(let error):
                VStack(spacing: 12) {
                    Image(systemName: "exclamationmark.triangle")
                    Text("The library could not be opened").font(.headline)
                    Text(error.localizedDescription).foregroundStyle(.secondary)
                }.padding(35)
            }
        }
        .defaultSize(width: 940, height: 600)
    }
}

struct LibraryView: View {
    @ObservedObject var store: LibraryStore
    @State private var selection: UUID?
    @State private var expanded = Set<UUID>()
    @State private var search = ""
    @State private var notice = ""
    @State private var error: String?
    @State private var editing: ECUFile?
    @State private var viewingLog: ECULog?
    @State private var draftName = ""
    @State private var draftNotes = ""
    @State private var draftVehicle = ""
    @State private var draftECU = ""
    @State private var draftSoftware = ""
    @State private var draftReview = ReviewStatus.draft
    @State private var reviewFilter: ReviewStatus?
    @State private var reviewingReport: ECUFile?
    @State private var compatibilityMessage: String?
    @State private var comparingLogs = false

    private var selected: ECUFile? { store.entry(selection) }
    private var selectedParent: UUID? { selected.map { $0.parentID ?? $0.id } }
    private var query: String { search.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var stocks: [ECUFile] {
        store.files.filter { $0.parentID == nil }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }
    private func matches(_ item: ECUFile) -> Bool {
        query.isEmpty || [item.name, item.filename, item.notes, item.vehicle ?? "", item.ecu ?? "", item.software ?? ""].contains { $0.localizedCaseInsensitiveContains(query) }
    }
    private var filteredStocks: [ECUFile] {
        stocks.filter { stock in
            let children = store.children(of: stock.id)
            if let reviewFilter {
                return children.contains { $0.reviewStatus == reviewFilter && (matches(stock) || matches($0)) }
            }
            return matches(stock) || children.contains(where: matches)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            topbar
            HSplitView {
                browser.frame(minWidth: 250, idealWidth: 310, maxWidth: 420)
                detail.frame(minWidth: 450, maxWidth: .infinity, maxHeight: .infinity)
            }
            Divider()
            HStack {
                Text("\(stocks.count) stock  ·  \(store.files.count - stocks.count) revisions")
                Spacer()
                Text(notice).lineLimit(1)
            }
            .font(.system(size: 11, design: .monospaced))
            .foregroundStyle(muted)
            .padding(.horizontal, 18)
            .frame(height: 32)
        }
        .background(libraryBackground)
        .foregroundStyle(.white)
        .preferredColorScheme(.dark)
        .frame(minWidth: 735, minHeight: 420)
        .alert("ECU File Library", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            do { try store.reload() } catch { self.error = error.localizedDescription }
        }
        .onOpenURL { request in
            do {
                try store.reload()
                receiveRevision(request)
            } catch { self.error = error.localizedDescription }
        }
        .alert("Compatibility Check", isPresented: Binding(get: { compatibilityMessage != nil }, set: {
            if !$0 { compatibilityMessage = nil }
        })) {
            Button("OK") { compatibilityMessage = nil }
        } message: { Text(compatibilityMessage ?? "") }
        .sheet(item: $reviewingReport) { file in
            VStack(alignment: .leading) {
                HStack {
                    Text("Revision Report").font(.headline)
                    Spacer()
                    Button("Export Report…") { exportReport(file) }
                    Button("Done") { reviewingReport = nil }
                }
                ScrollView {
                    Text(file.report ?? "").font(.system(.body, design: .monospaced))
                        .textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                }
            }.padding(16).frame(width: 720, height: 480)
        }
        .sheet(isPresented: $comparingLogs) { LogComparison(choices: familyLogs) }
        .sheet(item: $editing) { item in editor(item) }
        .sheet(item: $viewingLog) { log in
            LogViewer(log: log, url: store.logURL(log)) { exportLog(log) }
        }
    }

    private var topbar: some View {
        HStack(spacing: 12) {
            Image(systemName: "cpu")
                .font(.system(size: 21, weight: .semibold)).foregroundStyle(accent)
            Text("ECU File Library").font(.system(size: 20, weight: .semibold))
            Spacer()
            Menu("Family Archive") {
                Button("Import Family…") { importFamily() }
                Button("Export Selected Family…") { exportFamily() }.disabled(selectedParent == nil)
            }
            .fixedSize()
            Button { importFiles(parent: selectedParent) } label: { Label("Add Revision", systemImage: "plus.rectangle.on.rectangle") }
                .disabled(selectedParent == nil)
                .help("Add a child to the selected stock family")
            Button { importFiles(parent: nil) } label: { Label("Add Stock", systemImage: "plus") }
                .buttonStyle(.borderedProminent).tint(accent).foregroundStyle(.black)
        }
        .controlSize(.large)
        .padding(.horizontal, 18)
        .frame(height: 66)
        .background(sidebar)
        .overlay(alignment: .bottom) { Divider() }
    }

    private var browser: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Stock families").font(.headline)
            TextField("Search files or notes", text: $search)
                .textFieldStyle(.roundedBorder)
            Picker("Review status", selection: $reviewFilter) {
                Text("All revisions").tag(nil as ReviewStatus?)
                ForEach(ReviewStatus.allCases) { Text($0.rawValue).tag(Optional($0)) }
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    ForEach(filteredStocks) { stock in
                        let children = store.children(of: stock.id).filter { reviewFilter == nil || $0.reviewStatus == reviewFilter }
                        let isOpen = expanded.contains(stock.id) || !query.isEmpty || reviewFilter != nil
                        row(stock, count: children.count, isOpen: isOpen)
                        if isOpen {
                            ForEach(children.filter { matches(stock) || matches($0) }) { child in
                                row(child, count: nil, isOpen: false).padding(.leading, 22)
                            }
                        }
                    }
                    if filteredStocks.isEmpty {
                        Text(query.isEmpty ? "No stock files yet." : "No files match your search.")
                            .foregroundStyle(muted).padding(.vertical, 16)
                    }
                }
            }
        }
        .padding(14)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(sidebar)
    }

    private func row(_ item: ECUFile, count: Int?, isOpen: Bool) -> some View {
        HStack(spacing: 8) {
            if let count, count > 0 {
                Button {
                    if isOpen { expanded.remove(item.id) } else { expanded.insert(item.id) }
                } label: {
                    Image(systemName: isOpen ? "chevron.down" : "chevron.right").font(.system(size: 10, weight: .semibold))
                        .frame(width: 14, height: 22)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isOpen ? "Collapse revisions" : "Expand revisions")
                .disabled(!query.isEmpty)
            } else {
                Color.clear.frame(width: 14, height: 22).accessibilityHidden(true)
            }
            Button {
                selection = item.id
                if item.parentID == nil { expanded.insert(item.id) }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: item.parentID == nil ? "folder" : "doc")
                        .foregroundStyle(item.parentID == nil ? accent : muted)
                    Text(item.name).lineLimit(1)
                    Spacer(minLength: 3)
                    if let count, count > 0 {
                        Text("\(count)").font(.system(.caption, design: .monospaced)).foregroundStyle(muted)
                    }
                }
                .frame(maxWidth: .infinity, minHeight: 30, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 7)
        .padding(.vertical, 2)
        .background(selection == item.id ? accent.opacity(0.17) : .clear, in: RoundedRectangle(cornerRadius: 5))
    }

    private var detail: some View {
        Group {
            if let item = selected {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        VStack(alignment: .leading, spacing: 7) {
                            Text(item.name).font(.system(size: 27, weight: .semibold)).textSelection(.enabled)
                            if let parent = store.entry(item.parentID) {
                                Button { selection = parent.id; expanded.insert(parent.id) } label: {
                                    Label(parent.name, systemImage: "arrow.turn.down.right")
                                }.buttonStyle(.link).tint(accent)
                            } else {
                                Text("Stock file · \(store.children(of: item.id).count) revisions").foregroundStyle(muted)
                            }
                        }
                        VStack(alignment: .leading, spacing: 10) {
                            field("Original filename", item.filename)
                            if let family = store.entry(item.parentID) {
                                field("Review status", item.reviewStatus.rawValue)
                                if let source = store.entry(item.sourceID) {
                                    field("Derived from", source.name)
                                }
                                field("Stock size check", item.byteCount == family.byteCount
                                      ? "Same size as stock" : "Different size from stock · check the read and map pack")
                            }
                            if let stock = store.entry(item.parentID ?? item.id) {
                                if let vehicle = stock.vehicle, !vehicle.isEmpty { field("Vehicle", vehicle) }
                                if let ecu = stock.ecu, !ecu.isEmpty { field("ECU", ecu) }
                                if let software = stock.software, !software.isEmpty { field("Software number", software) }
                            }
                            let duplicates = store.duplicates(of: item)
                            if !duplicates.isEmpty {
                                field("Identical binaries", duplicates.prefix(5).map(\.name).joined(separator: ", ") +
                                    (duplicates.count > 5 ? " and more" : ""))
                            }
                            if let pack = store.mapPack(for: item) {
                                field(item.parentID == nil ? "Family map pack" : "Inherited map pack", pack.filename)
                            }
                            field("Size", "\(item.byteCount.formatted()) bytes")
                            field("Imported", item.importedAt.formatted(date: .abbreviated, time: .shortened))
                            field("SHA-256", item.sha256, monospaced: true)
                        }
                        .padding(15)
                        .background(card, in: RoundedRectangle(cornerRadius: 7))
                        HStack(spacing: 10) {
                            Button { openInMapbench(item) } label: { Label("Open in Mapbench", systemImage: "arrow.up.forward.app") }
                                .buttonStyle(.borderedProminent).tint(accent).foregroundStyle(.black)
                            Button { export(item) } label: { Label("Export Copy", systemImage: "square.and.arrow.up") }
                            Button {
                                draftName = item.name
                                draftNotes = item.notes
                                draftVehicle = item.vehicle ?? ""
                                draftECU = item.ecu ?? ""
                                draftSoftware = item.software ?? ""
                                draftReview = item.reviewStatus
                                editing = item
                            } label: { Label("Edit Details", systemImage: "pencil") }
                        }
                        if item.parentID == nil {
                            Button(store.mapPack(for: item) == nil ? "Add Map Pack…" : "Replace Map Pack…") {
                                attachMapPack(to: item)
                            }
                            Text("The family map pack applies to all revisions under this stock file.")
                                .font(.caption).foregroundStyle(muted)
                        }
                        Button("Check Compatibility…") { checkCompatibility(item) }
                        if item.report != nil { Button("View Revision Report…") { reviewingReport = item } }
                        logsSection(item)
                        if !item.notes.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Notes").font(.headline)
                                Text(item.notes).textSelection(.enabled)
                            }
                        }
                    }
                    .frame(maxWidth: 640, alignment: .leading)
                    .padding(26)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
                VStack(spacing: 12) {
                    Image(systemName: stocks.isEmpty ? "externaldrive.badge.plus" : "folder")
                        .font(.system(size: 38, weight: .light)).foregroundStyle(accent)
                    Text(stocks.isEmpty ? "Add a stock ECU file" : "Select a file").font(.title2.weight(.semibold))
                    Text(stocks.isEmpty ? "Tuned files and revisions appear beneath their stock file." : "Browse the stock families to view or export a file.")
                        .foregroundStyle(muted)
                    if stocks.isEmpty {
                        Button("Add Stock…") { importFiles(parent: nil) }.padding(.top, 5)
                    }
                }
                .padding(20)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    private func logsSection(_ item: ECUFile) -> some View {
        let logs = store.logs(for: item.id)
        return VStack(alignment: .leading, spacing: 9) {
            Divider()
            HStack {
                Text("Logs").font(.headline)
                Spacer()
                Button("Compare Logs…") { comparingLogs = true }.disabled(familyLogs.count < 2)
                Button { attachLogs(to: item) } label: { Label("Add Logs…", systemImage: "plus") }
            }
            if logs.isEmpty {
                Text("No logs attached to this file.").font(.callout).foregroundStyle(muted)
            }
            ForEach(logs) { log in
                HStack(spacing: 10) {
                    Image(systemName: "doc.text").foregroundStyle(accent)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(log.filename).lineLimit(1)
                        Text(ByteCountFormatter.string(fromByteCount: Int64(log.byteCount), countStyle: .file))
                            .font(.caption).foregroundStyle(muted)
                    }
                    Spacer()
                    Button("View") { viewingLog = log }.accessibilityLabel("View " + log.filename)
                    Button("Mapbench…") { openInMapbench(item, log: log) }.help("Open this binary and log for a map overlay")
                }
                .padding(9)
                .background(card, in: RoundedRectangle(cornerRadius: 5))
            }
        }
    }

    private func attachLogs(to file: ECUFile) {
        let panel = NSOpenPanel()
        panel.title = "Add Logs to " + file.name
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        panel.prompt = "Attach"
        panel.begin { response in
            guard response == .OK else { return }
            do {
                let added = try store.attachLogs(panel.urls, to: file.id)
                notice = "Attached " + added.count.formatted() + (added.count == 1 ? " log" : " logs")
            } catch { self.error = error.localizedDescription }
        }
    }

    private func exportLog(_ log: ECULog) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = log.filename
        panel.prompt = "Export"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try store.exportLog(log, to: url)
                notice = "Exported " + url.lastPathComponent
            } catch {
                viewingLog = nil
                self.error = error.localizedDescription
            }
        }
    }

    private func field(_ label: String, _ value: String, monospaced: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(muted)
            Text(value).font(monospaced ? .system(size: 12, design: .monospaced) : .body).textSelection(.enabled)
        }
    }

    private func editor(_ item: ECUFile) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Edit File Details").font(.title2.weight(.semibold))
            TextField("Display name", text: $draftName).textFieldStyle(.roundedBorder)
            if item.parentID == nil {
                TextField("Vehicle", text: $draftVehicle).textFieldStyle(.roundedBorder)
                TextField("ECU", text: $draftECU).textFieldStyle(.roundedBorder)
                TextField("Software number", text: $draftSoftware).textFieldStyle(.roundedBorder)
            } else {
                Picker("Review status", selection: $draftReview) {
                    ForEach(ReviewStatus.allCases) { Text($0.rawValue).tag($0) }
                }
            }
            Text("Notes").font(.headline)
            TextEditor(text: $draftNotes).frame(minHeight: 110)
            HStack {
                Spacer()
                Button("Cancel") { editing = nil }.keyboardShortcut(.cancelAction)
                Button("Save") {
                    do {
                        try store.update(item.id, name: draftName, notes: draftNotes, vehicle: draftVehicle, ecu: draftECU, software: draftSoftware, review: draftReview)
                        editing = nil
                        notice = "Details saved"
                    } catch { editing = nil; self.error = error.localizedDescription }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(draftName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(20).frame(width: 440)
    }

    private func importFiles(parent: UUID?) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = true
        panel.title = parent == nil ? "Add Stock Files" : "Add Revision Files"
        panel.prompt = "Add"
        panel.begin { response in
            guard response == .OK else { return }
            do {
                let added = try store.add(panel.urls, parentID: parent)
                if let parent { expanded.insert(parent) }
                selection = added.first?.id
                search = ""
                let duplicates = added.filter { !store.duplicates(of: $0).isEmpty }.count
                notice = "Imported " + added.count.formatted() + (added.count == 1 ? " file" : " files")
                if duplicates > 0 { notice += " · " + duplicates.formatted() + " with identical bytes in the library" }
            } catch { self.error = error.localizedDescription }
        }
    }

    private func attachMapPack(to parent: ECUFile) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.allowedContentTypes = LibraryStore.mapPackExtensions.sorted().compactMap { UTType(filenameExtension: $0) }
        panel.title = "Choose a Map Pack"
        panel.prompt = "Attach"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try store.attachMapPack(url, to: parent.id)
                notice = "Attached " + url.lastPathComponent
            } catch { self.error = error.localizedDescription }
        }
    }

    private func openInMapbench(_ item: ECUFile, log: ECULog? = nil) {
        let workspace = NSWorkspace.shared
        let sibling = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("Mapbench.app")
        let registered = workspace.urlForApplication(withBundleIdentifier: "local.mapbench.editor")
        let supportsHandoff: (URL) -> Bool = { Bundle(url: $0)?.object(forInfoDictionaryKey: "MapbenchLibraryHandoffVersion") as? Int == 1 }
        if let app = [sibling, registered].compactMap({ $0 }).first(where: supportsHandoff) {
            sendToMapbench(item, app: app, log: log)
        } else {
            let panel = NSOpenPanel()
            panel.title = "Choose the Mapbench App Included with ECU File Library"
            panel.allowedContentTypes = [.applicationBundle]
            panel.canChooseDirectories = false
            panel.prompt = "Choose Mapbench"
            panel.begin { response in
                guard response == .OK, let app = panel.url else { return }
                guard supportsHandoff(app) else {
                    error = "Choose the Mapbench.app included with the library download."
                    return
                }
                sendToMapbench(item, app: app, log: log)
            }
        }
    }

    private func sendToMapbench(_ item: ECUFile, app: URL, log: ECULog?) {
        do {
            let fm = FileManager.default
            let folder = fm.temporaryDirectory.appendingPathComponent("ECUFileLibraryHandoffs", isDirectory: true)
            if let siblings = try? fm.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey]) {
                let cutoff = Date().addingTimeInterval(-86400)
                for url in siblings where url.pathExtension == "mblibrary" && UUID(uuidString: url.deletingPathExtension().lastPathComponent) != nil {
                    if let updated = try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, updated < cutoff {
                        try? fm.removeItem(at: url)
                        try? fm.removeItem(at: url.deletingPathExtension().appendingPathExtension("log.json"))
                    }
                }
            }
            let request = try store.makeMapbenchRequest(item, in: folder, returnApp: Bundle.main.bundleURL, log: log)
            workspaceOpen(request, app: app)
        } catch { self.error = error.localizedDescription }
    }

    private func workspaceOpen(_ request: URL, app: URL) {
        let configuration = NSWorkspace.OpenConfiguration()
        let others = NSRunningApplication.runningApplications(withBundleIdentifier: "local.mapbench.editor")
        let path = app.resolvingSymlinksInPath().path
        configuration.createsNewApplicationInstance = !others.isEmpty &&
            !others.contains { $0.bundleURL?.resolvingSymlinksInPath().path == path }
        NSWorkspace.shared.open([request], withApplicationAt: app, configuration: configuration) { _, failure in
            DispatchQueue.main.async {
                if let failure { error = failure.localizedDescription }
                else { notice = "Sent to Mapbench" }
            }
        }
    }

    private var familyLogs: [LogChoice] {
        guard let id = selectedParent, let stock = store.entry(id) else { return [] }
        return ([stock] + store.children(of: id)).flatMap { item in
            store.logs(for: item.id).map { log in
                LogChoice(log: log, label: item.name + " · " + log.filename, url: store.logURL(log))
            }
        }
    }

    private func importFamily() {
        let panel = NSOpenPanel()
        panel.title = "Import a Stock Family"
        panel.canChooseDirectories = false
        if let type = UTType(filenameExtension: "ecufamily") { panel.allowedContentTypes = [type] }
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                let stock = try store.importFamily(from: url)
                selection = stock.id
                expanded.insert(stock.id)
                search = ""
                notice = "Imported stock family " + stock.name
            } catch { self.error = error.localizedDescription }
        }
    }

    private func exportFamily() {
        guard let id = selectedParent, let stock = store.entry(id) else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = stock.name.replacingOccurrences(of: "/", with: "-") + ".ecufamily"
        panel.prompt = "Export Family"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try store.exportFamily(id, to: url)
                notice = "Exported stock family " + stock.name
            } catch { self.error = error.localizedDescription }
        }
    }

    private func receiveRevision(_ request: URL) {
        guard request.pathExtension == "mbrevision" else { return }
        do {
            let file = try store.receiveMapbenchRevision(request)
            selection = file.id
            if let parent = file.parentID { expanded.insert(parent) }
            search = ""
            notice = "Saved revision " + file.name +
                (store.duplicates(of: file).isEmpty ? "" : " · Identical bytes already in the library")
        } catch { self.error = error.localizedDescription }
    }

    private func checkCompatibility(_ item: ECUFile) {
        do {
            let result = try store.compatibility(for: item)
            var checks = [result.sizeMatchesStock ? "Binary size matches stock." : "Binary size differs from stock."]
            checks.append(result.mapPack.map { "Attached pack: " + $0 } ?? "No map pack attached.")
            if let found = result.softwareTextFound {
                checks.append(found ? "Recorded software number appears in the binary as text."
                    : "Recorded software number could not be verified in the binary.")
            } else { checks.append("No software number recorded for this family.") }
            checks.append("Open Library Tools in Mapbench to check the map address ranges and Binary Base.")
            compatibilityMessage = checks.joined(separator: "\n")
        } catch { self.error = error.localizedDescription }
    }

    private func exportReport(_ file: ECUFile) {
        guard let report = file.report else { return }
        let panel = NSSavePanel()
        panel.nameFieldStringValue = file.name.replacingOccurrences(of: "/", with: "-") + "-report.txt"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do { try report.write(to: url, atomically: true, encoding: .utf8) }
            catch { reviewingReport = nil; self.error = error.localizedDescription }
        }
    }

    private func export(_ item: ECUFile) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = item.filename
        panel.prompt = "Export"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            do {
                try store.export(item.id, to: url)
                notice = "Exported \(url.lastPathComponent)"
            } catch { self.error = error.localizedDescription }
        }
    }
}

private struct LogViewer: View {
    private let log: ECULog
    private let result: Result<LogPreview, Error>
    private let export: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var raw = false
    @State private var page = 0

    init(log: ECULog, url: URL, export: @escaping () -> Void) {
        self.log = log
        self.result = Result { try LogPreview(url: url, filename: log.filename) }
        self.export = export
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(log.filename).font(.headline).lineLimit(1)
                Spacer()
                Button("Export Log…", action: export)
                Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
            }
            switch result {
            case .success(let preview):
                if preview.limitedBytes || preview.limitedRows {
                    Text("Showing a preview of this log. Export Log saves the full file.")
                        .font(.caption).foregroundStyle(muted)
                }
                if !preview.rows.isEmpty {
                    Picker("View", selection: $raw) {
                        Text("Table").tag(false)
                        Text("Text").tag(true)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(width: 170)
                }
                if raw || preview.rows.isEmpty {
                    ScrollView([.horizontal, .vertical]) {
                        Text(preview.text).font(.system(size: 12, design: .monospaced))
                            .textSelection(.enabled).fixedSize(horizontal: true, vertical: true)
                            .padding(12)
                    }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                        .background(card)
                } else { table(preview.rows) }
            case .failure(let error):
                VStack(spacing: 9) {
                    Image(systemName: "doc.text").font(.system(size: 28)).foregroundStyle(accent)
                    Text(error.localizedDescription).multilineTextAlignment(.center)
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .padding(16).frame(width: 730, height: 470).background(libraryBackground)
    }

    private func table(_ rows: [[String]]) -> some View {
        let columns = rows.map(\.count).max() ?? 1
        let visible = min(columns, 100)
        let pageSize = 200
        let totalPages = max(1, (rows.count - 1 + pageSize - 1) / pageSize)
        let start = 1 + page * pageSize, end = min(start + pageSize, rows.count)
        return VStack(alignment: .leading, spacing: 7) {
            ScrollView([.horizontal, .vertical]) {
                LazyVStack(alignment: .leading, spacing: 1, pinnedViews: [.sectionHeaders]) {
                    Section {
                        ForEach(start..<end, id: \.self) { index in
                            tableRow(rows[index], columns: visible, rowNumber: String(index), header: false)
                        }
                    } header: {
                        tableRow(rows[0], columns: visible, rowNumber: "#", header: true)
                    }
                }
            }.frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading).background(card)
            HStack {
                Text(columns > visible ? "First 100 columns" : "\(visible) columns").foregroundStyle(muted)
                Spacer()
                Button("Previous") { page -= 1 }.disabled(page == 0)
                Text("\(page + 1) / \(totalPages)").monospacedDigit()
                Button("Next") { page += 1 }.disabled(page + 1 >= totalPages)
            }.font(.caption)
        }
    }

    private func tableRow(_ row: [String], columns: Int, rowNumber: String, header: Bool) -> some View {
        HStack(spacing: 1) {
            Text(rowNumber).foregroundStyle(muted).frame(width: 48, alignment: .trailing)
                .padding(4)
            ForEach(0..<columns, id: \.self) { index in
                let value = index < row.count ? row[index] : ""
                Text(value.isEmpty && header ? "Column " + (index + 1).formatted() : value)
                    .lineLimit(1).help(value).textSelection(.enabled)
                    .frame(width: 118, alignment: .leading).padding(5)
                    .background(header ? accent.opacity(0.14) : sidebar)
            }
        }
        .font(.system(size: 12, weight: header ? .semibold : .regular, design: .monospaced))
        .background(card)
    }
}
