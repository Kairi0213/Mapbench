import Darwin
import Foundation
import CryptoKit

struct ECUFile: Codable, Identifiable, Equatable {
    let id: UUID
    let parentID: UUID?
    let filename: String
    let importedAt: Date
    let byteCount: Int
    let sha256: String
    var name: String
    var notes: String
    var vehicle: String? = nil
    var ecu: String? = nil
    var software: String? = nil
    var sourceID: UUID? = nil
    var review: ReviewStatus? = nil
    var report: String? = nil
    var reviewStatus: ReviewStatus { review ?? .draft }
}

enum ReviewStatus: String, Codable, CaseIterable, Identifiable {
    case draft = "Draft", tested = "Tested", archived = "Archived"
    var id: String { rawValue }
}

struct ECUMapPack: Codable, Equatable {
    let id: UUID
    let filename: String
}

struct ECULog: Codable, Identifiable, Equatable {
    let id: UUID
    let filename: String
    let byteCount: Int
    let importedAt: Date
}

enum LibraryError: LocalizedError {
    case indexChanged, invalidLog, invalidArchive, archiveTooLarge, invalidReturn, invalidFile(String), invalidParent, missingEntry, emptyName, unsupportedLibrary, invalidHierarchy, unsupportedPack

    case differentFolder

    var errorDescription: String? {
        switch self {
        case .indexChanged: return "The library changed in another process. Refresh it and retry."
        case .invalidLog: return "Choose a delimited log with a header and numeric samples."
        case .invalidArchive: return "The family archive is incomplete or invalid."
        case .archiveTooLarge: return "The family exceeds the 128 MiB archive limit."
        case .invalidReturn: return "The Mapbench revision request is invalid or has expired."
        case .differentFolder: return "This revision came from a different library folder. Switch to that folder in MBSuite and reopen ECU File Library before saving."
        case .invalidFile(let name): return "\(name) is empty or is not a regular file."
        case .invalidParent: return "Choose a stock file as the parent."
        case .missingEntry: return "This file is no longer in the library."
        case .emptyName: return "Enter a display name."
        case .unsupportedLibrary: return "This library was saved by a newer version."
        case .unsupportedPack: return "Choose a KP, XDF, RomRaider XML, A2L, DAMOS, or Mapbench JSON file."
        case .invalidHierarchy: return "The library index contains an invalid stock and revision relationship."
        }
    }
}

final class LibraryStore: ObservableObject {
    private struct Index: Codable {
        let version: Int
        let files: [ECUFile]
        let mapPacks: [UUID: ECUMapPack]?
        let logs: [UUID: [ECULog]]?
    }

    private let folder: URL
    private var objects: URL { folder.appendingPathComponent("Files", isDirectory: true) }
    private var indexURL: URL { folder.appendingPathComponent("Library.json") }
    private let fm = FileManager.default
    private var loadedIndex: Data?
    @Published private(set) var files: [ECUFile] = []
    @Published private(set) var mapPacks: [UUID: ECUMapPack] = [:]
    @Published private(set) var fileLogs: [UUID: [ECULog]] = [:]
    static let mapPackExtensions = Set(["kp", "xdf", "xml", "a2l", "dam", "damos", "json"])

    init(folder: URL) throws {
        self.folder = folder
        guard !fm.fileExists(atPath: folder.appendingPathComponent(".portable-library-v1").path)
        else { throw LibraryError.unsupportedLibrary }
        try fm.createDirectory(at: objects, withIntermediateDirectories: true)
        try reload()
    }

    private func readIndex() throws -> Data? {
        do { return try Data(contentsOf: indexURL) }
        catch let error as NSError where error.domain == NSCocoaErrorDomain && error.code == NSFileReadNoSuchFileError { return nil }
    }

    func reload() throws {
        let data = try readIndex()
        guard data != loadedIndex else { return }
        guard let data else {
            files = []; fileLogs = [:]; mapPacks = [:]; loadedIndex = nil
            return
        }
        let index = try JSONDecoder().decode(Index.self, from: data)
        guard index.version == 1 else { throw LibraryError.unsupportedLibrary }
        let allIDs = Set(index.files.map(\.id))
        let parents = Set(index.files.filter { $0.parentID == nil }.map(\.id))
        guard allIDs.count == index.files.count,
              index.files.allSatisfy({ file in file.parentID.map { parents.contains($0) } ?? true })
        else { throw LibraryError.invalidHierarchy }
        guard (index.mapPacks ?? [:]).keys.allSatisfy({ parents.contains($0) }) else { throw LibraryError.invalidHierarchy }
        guard (index.logs ?? [:]).keys.allSatisfy({ allIDs.contains($0) }) else { throw LibraryError.invalidHierarchy }
        files = index.files
        fileLogs = index.logs ?? [:]
        mapPacks = index.mapPacks ?? [:]
        loadedIndex = data
    }

    static func standardFolder() throws -> URL {
        let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                  appropriateFor: nil, create: true)
        let preference = support.appendingPathComponent("ECU File Library Location.json")
        let data: Data
        do { data = try Data(contentsOf: preference) }
        catch let error as NSError where error.domain == NSCocoaErrorDomain && error.code == NSFileReadNoSuchFileError {
            return support.appendingPathComponent("ECU File Library", isDirectory: true)
        }
        let location = try JSONDecoder().decode([String:String].self, from: data)
        guard let path = location["folder"], path.hasPrefix("/") else { throw LibraryError.invalidHierarchy }
        return URL(fileURLWithPath: path, isDirectory: true)
    }

    private func persist(_ list: [ECUFile], packs: [UUID: ECUMapPack]? = nil, logs: [UUID: [ECULog]]? = nil) throws {
        let nextLogs = logs ?? fileLogs
        let nextPacks = packs ?? mapPacks
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let lockURL = folder.appendingPathComponent(".index.lock")
        let descriptor = Darwin.open(lockURL.path, O_RDWR | O_CREAT | O_NOFOLLOW, 0o600)
        guard descriptor >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
        defer { Darwin.close(descriptor) }
        while flock(descriptor, LOCK_EX) != 0 {
            if errno != EINTR { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
        }
        guard try readIndex() == loadedIndex else {
            try reload()
            throw LibraryError.indexChanged
        }
        let encoded = try encoder.encode(Index(version: 1, files: list, mapPacks: nextPacks, logs: nextLogs))
        try encoded.write(to: indexURL, options: .atomic)
        loadedIndex = encoded
        files = list
        mapPacks = nextPacks
        fileLogs = nextLogs
    }

    struct Compatibility: Encodable {
        let sizeMatchesStock: Bool
        let mapPack: String?
        let recordedSoftware: String?
        let softwareTextFound: Bool?
    }

    func compatibility(for file: ECUFile) throws -> Compatibility {
        guard let stock = entry(file.parentID ?? file.id) else { throw LibraryError.missingEntry }
        let software = stock.software?.trimmingCharacters(in: .whitespacesAndNewlines)
        let recorded = software?.isEmpty == false ? software : nil
        let found = try recorded.map { value in
            try Data(contentsOf: storedURL(file), options: .mappedIfSafe).range(of: Data(value.utf8)) != nil
        }
        return Compatibility(sizeMatchesStock: file.byteCount == stock.byteCount, mapPack: mapPack(for: stock)?.filename,
                             recordedSoftware: recorded, softwareTextFound: found)
    }

    func storedURL(_ file: ECUFile) -> URL {
        objects.appendingPathComponent(file.id.uuidString, isDirectory: false)
    }

    func entry(_ id: UUID?) -> ECUFile? { files.first { $0.id == id } }

    func children(of id: UUID) -> [ECUFile] {
        files.filter { $0.parentID == id }.sorted { $0.importedAt > $1.importedAt }
    }

    @discardableResult
    func add(_ urls: [URL], parentID: UUID?, sourceID: UUID? = nil, name: String? = nil, notes: String = "", report: String? = nil) throws -> [ECUFile] {
        let label = name?.trimmingCharacters(in: .whitespacesAndNewlines)
        if label == "" { throw LibraryError.emptyName }
        if let parentID {
            guard let parent = entry(parentID), parent.parentID == nil else { throw LibraryError.invalidParent }
        }
        if let sourceID {
            guard let parentID, let source = entry(sourceID), source.id == parentID || source.parentID == parentID
            else { throw LibraryError.invalidParent }
        }
        var imported: [ECUFile] = []
        do {
            for url in urls {
                let info = try url.resourceValues(forKeys: [.isRegularFileKey])
                guard info.isRegularFile == true else { throw LibraryError.invalidFile(url.lastPathComponent) }
                let bytes = try Data(contentsOf: url, options: .mappedIfSafe)
                guard !bytes.isEmpty else { throw LibraryError.invalidFile(url.lastPathComponent) }
                let file = ECUFile(id: UUID(), parentID: parentID, filename: url.lastPathComponent,
                    importedAt: Date(), byteCount: bytes.count,
                    sha256: SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined(),
                    name: label ?? url.deletingPathExtension().lastPathComponent, notes: notes,
                    sourceID: sourceID, review: parentID == nil ? nil : .draft, report: report)
                try bytes.write(to: storedURL(file), options: .atomic)
                imported.append(file)
            }
            if !imported.isEmpty { try persist(files + imported) }
            return imported
        } catch {
            for file in imported { try? fm.removeItem(at: storedURL(file)) }
            throw error
        }
    }

    func mapPack(for file: ECUFile) -> ECUMapPack? {
        mapPacks[file.parentID ?? file.id]
    }

    private func packURL(_ pack: ECUMapPack) -> URL {
        objects.appendingPathComponent(pack.id.uuidString)
            .appendingPathExtension(URL(fileURLWithPath: pack.filename).pathExtension.lowercased())
    }

    func exportMapPack(for id: UUID, to destination: URL) throws {
        guard let file = entry(id) else { throw LibraryError.missingEntry }
        guard let pack = mapPack(for: file) else { throw LibraryError.unsupportedPack }
        try Data(contentsOf: packURL(pack), options: .mappedIfSafe).write(to: destination, options: .atomic)
    }

    func attachMapPack(_ input: URL, to parentID: UUID) throws {
        guard let parent = entry(parentID), parent.parentID == nil else { throw LibraryError.invalidParent }
        guard Self.mapPackExtensions.contains(input.pathExtension.lowercased()) else { throw LibraryError.unsupportedPack }
        guard try input.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
            throw LibraryError.invalidFile(input.lastPathComponent)
        }
        let bytes = try Data(contentsOf: input, options: .mappedIfSafe)
        guard !bytes.isEmpty else { throw LibraryError.invalidFile(input.lastPathComponent) }
        let pack = ECUMapPack(id: UUID(), filename: input.lastPathComponent)
        let previous = mapPacks[parentID]
        var next = mapPacks
        next[parentID] = pack
        let destination = packURL(pack)
        try bytes.write(to: destination, options: .atomic)
        do {
            try persist(files, packs: next)
        } catch {
            try? fm.removeItem(at: destination)
            throw error
        }
        if let previous { try? fm.removeItem(at: packURL(previous)) }
    }

    func makeMapbenchRequest(_ file: ECUFile, in folder: URL, returnApp: URL? = nil, log: ECULog? = nil) throws -> URL {
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        let format = "mapbench-ecu-library-1"
        var document = ["format": format, "binaryPath": storedURL(file).path, "binaryName": file.filename]
        if let stock = entry(file.parentID ?? file.id) {
            document["stockPath"] = storedURL(stock).path
            document["stockSize"] = String(stock.byteCount)
            document["software"] = stock.software ?? ""
            let source = entry(file.sourceID)
            if let source {
                document["sourcePath"] = storedURL(source).path
                document["sourceName"] = source.name
            }
        }
        document["libraryRoot"] = self.folder.resolvingSymlinksInPath().path
        document["fileID"] = file.id.uuidString
        document["review"] = file.parentID == nil ? "Stock" : file.reviewStatus.rawValue
        document["familyID"] = (file.parentID ?? file.id).uuidString
        if let returnApp { document["returnApp"] = returnApp.path }
        if let pack = mapPack(for: file) {
            document["packPath"] = packURL(pack).path
            document["packName"] = pack.filename
        }
        let request = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension("mblibrary")
        var sidecar: URL?
        if let log {
            guard logs(for: file.id).contains(log) else { throw LibraryError.missingEntry }
            let preview = try LogPreview(url: logURL(log), filename: log.filename)
            guard preview.rows.count>1 else { throw LibraryError.invalidLog }
            let url = request.deletingPathExtension().appendingPathExtension("log.json")
            let data = try JSONEncoder().encode(preview.rows)
            guard data.count <= 8 * 1024 * 1024 else { throw LibraryError.invalidLog }
            try data.write(to: url, options: .atomic)
            sidecar = url
            document["logName"] = log.filename
        }
        do { try JSONEncoder().encode(document).write(to: request, options: .atomic) }
        catch {
            if let sidecar { try? fm.removeItem(at: sidecar) }
            throw error
        }
        return request
    }

    func logs(for id: UUID) -> [ECULog] { fileLogs[id, default: []] }

    func logURL(_ log: ECULog) -> URL {
        objects.appendingPathComponent("log-"+log.id.uuidString)
    }

    @discardableResult
    func attachLogs(_ urls: [URL], to id: UUID) throws -> [ECULog] {
        guard entry(id) != nil else { throw LibraryError.missingEntry }
        var imported: [ECULog] = []
        do {
            for url in urls {
                let info = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
                guard info.isRegularFile == true, let size = info.fileSize, size > 0 else {
                    throw LibraryError.invalidFile(url.lastPathComponent)
                }
                let log = ECULog(id: UUID(), filename: url.lastPathComponent, byteCount: size, importedAt: Date())
                try fm.copyItem(at: url, to: logURL(log))
                imported.append(log)
            }
            if !imported.isEmpty {
                var next = fileLogs
                next[id, default: []].append(contentsOf: imported)
                try persist(files, logs: next)
            }
            return imported
        } catch {
            for log in imported { try? fm.removeItem(at: logURL(log)) }
            throw error
        }
    }

    func exportLog(_ log: ECULog, to destination: URL) throws {
        let source = logURL(log)
        if destination.standardizedFileURL == source.standardizedFileURL { return }
        try Data(contentsOf: source, options: .mappedIfSafe).write(to: destination, options: .atomic)
    }

    func update(_ id: UUID, name: String, notes: String, vehicle: String? = nil, ecu: String? = nil, software: String? = nil, review: ReviewStatus? = nil) throws {
        let cleaned = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { throw LibraryError.emptyName }
        guard let index = files.firstIndex(where: { $0.id == id }) else { throw LibraryError.missingEntry }
        var list = files
        list[index].name = cleaned
        list[index].notes = notes
        if list[index].parentID == nil {
            if let vehicle { list[index].vehicle = vehicle }
            if let ecu { list[index].ecu = ecu }
            if let software { list[index].software = software }
        } else if let review { list[index].review = review }
        try persist(list)
    }

    func export(_ id: UUID, to destination: URL) throws {
        guard let file = entry(id) else { throw LibraryError.missingEntry }
        let source = storedURL(file)
        if destination.standardizedFileURL == source.standardizedFileURL { return }
        try Data(contentsOf: source, options: .mappedIfSafe).write(to: destination, options: .atomic)
    }
}

extension LibraryStore {
    private struct FamilyArchive: Codable {
        struct Item: Codable {
            let file: ECUFile
            let bytes: Data
            let logs: [CapturedLog]
        }
        struct CapturedLog: Codable {
            let log: ECULog
            let bytes: Data
        }
        struct Pack: Codable {
            let filename: String
            let bytes: Data
        }
        let format: String
        let items: [Item]
        let pack: Pack?
    }

    private static let familyLimit = 128 * 1024 * 1024

    func duplicates(of file: ECUFile) -> [ECUFile] {
        files.filter { $0.id != file.id && $0.sha256 == file.sha256 }
    }

    func exportFamily(_ id: UUID, to destination: URL) throws {
        guard let stock = entry(id), stock.parentID == nil else { throw LibraryError.invalidParent }
        var remaining = Self.familyLimit
        func capture(_ url: URL) throws -> Data {
            let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size <= remaining else { throw LibraryError.archiveTooLarge }
            let bytes = try Data(contentsOf: url)
            guard !bytes.isEmpty else { throw LibraryError.invalidArchive }
            guard bytes.count <= remaining else { throw LibraryError.archiveTooLarge }
            remaining -= bytes.count
            return bytes
        }
        let items = try ([stock] + children(of: id)).map { file in
            try FamilyArchive.Item(file: file, bytes: capture(storedURL(file)), logs: logs(for: file.id).map { log in
                try FamilyArchive.CapturedLog(log: log, bytes: capture(logURL(log)))
            })
        }
        let pack = try mapPacks[id].map { try FamilyArchive.Pack(filename: $0.filename, bytes: capture(packURL($0))) }
        let archive = FamilyArchive(format: "mapbench-ecu-family-1", items: items, pack: pack)
        try JSONEncoder().encode(archive).write(to: destination, options: .atomic)
    }

    @discardableResult
    func importFamily(from url: URL) throws -> ECUFile {
        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard size <= Self.familyLimit * 3 / 2 else { throw LibraryError.archiveTooLarge }
        let archive = try JSONDecoder().decode(FamilyArchive.self, from: Data(contentsOf: url))
        guard archive.format == "mapbench-ecu-family-1", let first = archive.items.first,
              first.file.parentID == nil, !first.file.name.isEmpty,
              archive.items.dropFirst().allSatisfy({ $0.file.parentID == first.file.id }),
              Set(archive.items.map { $0.file.id }).count == archive.items.count
        else { throw LibraryError.invalidArchive }
        var remaining = Self.familyLimit
        var created: [URL] = []
        func write(_ data: Data, to path: URL) throws {
            guard !data.isEmpty else { throw LibraryError.invalidArchive }
            guard data.count <= remaining else { throw LibraryError.archiveTooLarge }
            remaining -= data.count
            try data.write(to: path, options: .atomic)
            created.append(path)
        }
        let ids = Dictionary(uniqueKeysWithValues: archive.items.map { ($0.file.id, UUID()) })
        guard let stockID = ids[first.file.id], archive.items.allSatisfy({ item in
            item.file.sourceID.map { ids[$0] != nil && $0 != item.file.id } ?? true
        }) else { throw LibraryError.invalidArchive }
        var inserted: [ECUFile] = [], nextLogs = fileLogs, nextPacks = mapPacks
        do {
            for (index, item) in archive.items.enumerated() {
                let old = item.file
                let digest = Self.digest(item.bytes)
                guard digest == old.sha256, item.bytes.count == old.byteCount else { throw LibraryError.invalidArchive }
                guard let id = ids[old.id] else { throw LibraryError.invalidArchive }
                let file = ECUFile(id: id, parentID: index == 0 ? nil : stockID,
                    filename: old.filename, importedAt: old.importedAt, byteCount: item.bytes.count,
                    sha256: digest, name: old.name, notes: old.notes, vehicle: old.vehicle, ecu: old.ecu, software: old.software,
                    sourceID: old.sourceID.flatMap { ids[$0] }, review: old.review, report: old.report)
                try write(item.bytes, to: storedURL(file))
                inserted.append(file)
                nextLogs[file.id] = try item.logs.map { itemLog in
                    let log = ECULog(id: UUID(), filename: itemLog.log.filename, byteCount: itemLog.bytes.count,
                                     importedAt: itemLog.log.importedAt)
                    try write(itemLog.bytes, to: logURL(log))
                    return log
                }
            }
            if let captured = archive.pack {
                guard Self.mapPackExtensions.contains(URL(fileURLWithPath: captured.filename).pathExtension.lowercased())
                else { throw LibraryError.unsupportedPack }
                let pack = ECUMapPack(id: UUID(), filename: captured.filename)
                try write(captured.bytes, to: packURL(pack))
                nextPacks[stockID] = pack
            }
            try persist(files + inserted, packs: nextPacks, logs: nextLogs)
            return inserted[0]
        } catch {
            for path in created { try? fm.removeItem(at: path) }
            throw error
        }
    }

    private static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    @discardableResult
    func receiveMapbenchRevision(_ request: URL) throws -> ECUFile {
        let info = try request.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey])
        let expected = fm.temporaryDirectory.appendingPathComponent("ECULibraryReturns").resolvingSymlinksInPath()
        guard info.isRegularFile == true, info.isSymbolicLink != true, let size = info.fileSize, size > 0, size < 32768,
              request.pathExtension == "mbrevision",
              request.deletingLastPathComponent().resolvingSymlinksInPath().path == expected.path,
              UUID(uuidString: request.deletingPathExtension().lastPathComponent) != nil
        else { throw LibraryError.invalidReturn }
        let details = try JSONDecoder().decode([String:String].self, from: Data(contentsOf: request))
        guard details["format"] == "mapbench-library-revision-1",
              let value = details["familyID"], let id = UUID(uuidString: value),
              let parent = entry(id), parent.parentID == nil,
              let name = details["name"], !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              name.count <= 120, let notes = details["notes"], notes.count <= 4000
        else { throw LibraryError.invalidReturn }
        if let sourceRoot = details["libraryRoot"], sourceRoot != folder.resolvingSymlinksInPath().path {
            throw LibraryError.differentFolder
        }
        let source = request.deletingPathExtension().appendingPathExtension("bin")
        let attributes = try source.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey])
        guard attributes.isRegularFile == true, attributes.isSymbolicLink != true,
              let size = attributes.fileSize, size > 0, size <= 64 * 1024 * 1024
        else { throw LibraryError.invalidReturn }
        let bytes = try Data(contentsOf: source, options: .mappedIfSafe)
        let filename = name.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: ":", with: "-") + ".bin"
        var sourceID: UUID?
        if let sourceValue = details["sourceID"], !sourceValue.isEmpty {
            guard let source = UUID(uuidString: sourceValue), let from = entry(source),
                  from.id == id || from.parentID == id else { throw LibraryError.invalidReturn }
            sourceID = source
        }
        let reportURL = request.deletingPathExtension().appendingPathExtension("txt")
        var report: String?
        if fm.fileExists(atPath: reportURL.path) {
            let info = try reportURL.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey])
            guard info.isRegularFile == true, info.isSymbolicLink != true, (info.fileSize ?? Int.max) <= 256 * 1024
            else { throw LibraryError.invalidReturn }
            report = try String(contentsOf: reportURL, encoding: .utf8)
        }
        let file = ECUFile(id: UUID(), parentID: id, filename: filename, importedAt: Date(),
                           byteCount: bytes.count, sha256: Self.digest(bytes), name: name, notes: notes,
                           sourceID: sourceID, review: .draft, report: report)
        let destination = storedURL(file)
        try bytes.write(to: destination, options: .atomic)
        do {
            try persist(files + [file])
        } catch {
            try? fm.removeItem(at: destination)
            throw error
        }
        try? fm.removeItem(at: request)
        try? fm.removeItem(at: source)
        if report != nil { try? fm.removeItem(at: reportURL) }
        return file
    }
}
