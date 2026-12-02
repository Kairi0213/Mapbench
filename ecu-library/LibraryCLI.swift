import Foundation
import Darwin

@main
struct LibraryCLI {
    struct Details: Decodable {
        var name: String?
        var notes: String?
        var vehicle: String?
        var ecu: String?
        var software: String?
        var review: ReviewStatus?
        var report: String?
    }

    struct EntryDetails: Encodable {
        let file: ECUFile
        let reviewStatus: String
        let familyID: UUID
        let mapPack: ECUMapPack?
        let logs: [ECULog]
        let duplicates: [UUID]
    }

    struct Preview: Encodable {
        let text: String
        let rows: [[String]]
        let limited: Bool
    }

    static let help = """
    ECU File Library CLI
      eculib capabilities
      eculib [--library DIRECTORY] list
      eculib [--library DIRECTORY] show <file-id>
      eculib [--library DIRECTORY] find <search-text> [Stock|Draft|Tested|Archived]
      eculib [--library DIRECTORY] compatibility <file-id>
      eculib [--library DIRECTORY] add-stock <binary>
      eculib [--library DIRECTORY] add-revision <stock-id> <binary> [source-id]
      eculib [--library DIRECTORY] update <file-id> <details.json>
      eculib [--library DIRECTORY] attach-pack <stock-id> <map-pack>
      eculib [--library DIRECTORY] export-pack <file-id> <output>
      eculib [--library DIRECTORY] attach-log <file-id> <log>
      eculib [--library DIRECTORY] read-log <file-id> <log-id>
      eculib [--library DIRECTORY] export-log <file-id> <log-id> <output>
      eculib [--library DIRECTORY] export <file-id> <binary-out>
      eculib [--library DIRECTORY] export-family <stock-id> <archive-out>
      eculib [--library DIRECTORY] import-family <archive>
      eculib [--library DIRECTORY] report <file-id>
      eculib [--library DIRECTORY] export-report <file-id> <output>
      eculib [--library DIRECTORY] compare-logs <file-id> <log-id> <file-id> <log-id> [x-channel y-channel]
      eculib [--library DIRECTORY] handoff <file-id> <directory> [log-id]
      eculib [--library DIRECTORY] launch <file-id> <Mapbench.app> [log-id]
      eculib [--library DIRECTORY] save-revision <source-id> <binary> <details.json>
    """

    static func main() {
        do { try run(Array(CommandLine.arguments.dropFirst())) }
        catch {
            if let data = try? JSONEncoder().encode(["error":error.localizedDescription, "code":"ECULIB_ERROR"]) {
                FileHandle.standardError.write(data)
                FileHandle.standardError.write(Data([10]))
            }
            exit(1)
        }
    }

    private static func run(_ arguments: [String]) throws {
        var args = arguments
        var root: URL?
        if args.first == "--library" {
            guard args.count>=2 else { throw Failure("Specify the library directory.") }
            root = url(args[1])
            args.removeFirst(2)
        }
        guard let command = args.first, command != "--help", command != "help" else { print(help); return }
        args.removeFirst()
        if command=="capabilities" {
            guard args.isEmpty else { throw Failure("Run eculib capabilities without arguments.") }
            let commands=help.split(separator:"\n").dropFirst().dropFirst().compactMap { line in
                line.split(separator:" ").dropFirst(3).first.map(String.init)
            }
            try emit(["commands":["capabilities"]+commands,
                      "reviewStatuses":["Stock","Draft","Tested","Archived"]])
            return
        }
        let store = try LibraryStore(folder: root ?? LibraryStore.standardFolder())
        func arity(_ minimum: Int, _ maximum: Int? = nil) throws {
            guard args.count>=minimum, args.count<=(maximum ?? minimum) else { throw Failure("Incorrect argument count. Run eculib --help.") }
        }
        func file(_ index: Int) throws -> ECUFile {
            guard let id = UUID(uuidString: args[index]), let entry = store.entry(id) else { throw LibraryError.missingEntry }
            return entry
        }
        func log(_ owner: ECUFile, _ index: Int = 1) throws -> ECULog {
            guard let id = UUID(uuidString: args[index]), let log = store.logs(for: owner.id).first(where: { $0.id == id })
            else { throw Failure("Log does not belong to this file.") }
            return log
        }
        func detail(_ entry: ECUFile) -> EntryDetails {
            EntryDetails(file:entry,reviewStatus:entry.parentID == nil ? "Stock" : entry.reviewStatus.rawValue,
                familyID:entry.parentID ?? entry.id,mapPack:store.mapPack(for:entry),logs:store.logs(for:entry.id),
                duplicates:store.duplicates(of:entry).map(\.id))
        }

        switch command {
        case "list":
            try arity(0); try emit(store.files)
        case "find":
            try arity(1,2)
            let needle=args[0], filter=args.count==2 ? args[1] : nil
            if let filter, !["Stock","Draft","Tested","Archived"].contains(filter) { throw Failure("Unknown review status.") }
            try emit(store.files.map(detail).filter { detail in
                let file=detail.file
                let stock=store.entry(detail.familyID)
                let fields=[file.name,file.filename,file.notes,stock?.vehicle ?? "",stock?.ecu ?? "",stock?.software ?? ""]
                return (filter == nil || filter == detail.reviewStatus) &&
                    (needle.isEmpty || fields.contains { $0.localizedCaseInsensitiveContains(needle) })
            })
        case "compatibility":
            try arity(1); try emit(store.compatibility(for:file(0)))
        case "show":
            try arity(1); try emit(detail(file(0)))
        case "add-stock":
            try arity(1); try emit(store.add([url(args[0])],parentID:nil))
        case "add-revision":
            try arity(2,3)
            let parent=try file(0)
            let source=try args.count==3 ? file(2).id : nil
            try emit(store.add([url(args[1])],parentID:parent.id,sourceID:source))
        case "update":
            try arity(2)
            let entry=try file(0)
            let details=try JSONDecoder().decode(Details.self,from:Data(contentsOf:url(args[1])))
            if details.review != nil, entry.parentID==nil { throw Failure("Review status applies to revisions.") }
            if entry.parentID != nil && (details.vehicle != nil || details.ecu != nil || details.software != nil) {
                throw Failure("Update vehicle, ECU, and software on the stock family.")
            }
            try store.update(entry.id,name:details.name ?? entry.name,notes:details.notes ?? entry.notes,
                vehicle:details.vehicle,ecu:details.ecu,software:details.software,review:details.review)
            if let updated=store.entry(entry.id) { try emit(detail(updated)) }
        case "attach-pack":
            try arity(2)
            let stock=try file(0)
            try store.attachMapPack(url(args[1]),to:stock.id)
            try emit(detail(stock))
        case "export-pack":
            try arity(2)
            let id=try file(0).id
            try exportNew(url(args[1])) { try store.exportMapPack(for:id,to:$0) }
        case "attach-log":
            try arity(2); try emit(store.attachLogs([url(args[1])],to:file(0).id))
        case "read-log":
            try arity(2)
            let item=try log(file(0))
            let preview=try LogPreview(url:store.logURL(item),filename:item.filename)
            try emit(Preview(text:preview.text,rows:preview.rows,limited:preview.limitedBytes || preview.limitedRows))
        case "export-log":
            try arity(3)
            let item=try log(file(0))
            try exportNew(url(args[2])) { try store.exportLog(item,to:$0) }
        case "export":
            try arity(2)
            let id=try file(0).id
            try exportNew(url(args[1])) { try store.export(id,to:$0) }
        case "export-family":
            try arity(2)
            let id=try file(0).id
            try exportNew(url(args[1])) { try store.exportFamily(id,to:$0) }
        case "import-family":
            try arity(1); try emit(detail(store.importFamily(from:url(args[0]))))
        case "compare-logs":
            try arity(4,6)
            if args.count==5 { throw Failure("Choose both the horizontal channel and signal.") }
            let first=try file(0), second=try file(2)
            guard (first.parentID ?? first.id)==(second.parentID ?? second.id) else { throw Failure("Choose logs from one stock family.") }
            let one=try log(first,1), two=try log(second,3)
            guard one.id != two.id else { throw Failure("Choose two different logs.") }
            let a=try LogPreview(url:store.logURL(one),filename:one.filename), b=try LogPreview(url:store.logURL(two),filename:two.filename)
            let before=LogSeries(a), after=LogSeries(b)
            let other=Set(after.numericChannels().map { $0.lowercased() })
            let common=before.numericChannels().filter { other.contains($0.lowercased()) }
            if args.count==4 { try emit(["channels":common]); return }
            let x=args[4], y=args[5]
            guard x.caseInsensitiveCompare(y) != .orderedSame,
                  [x,y].allSatisfy({ value in common.contains { $0.caseInsensitiveCompare(value) == .orderedSame } })
            else { throw Failure("Choose two distinct shared numeric channels.") }
            func points(_ series: LogSeries) -> [[Double]] {
                let values=series.points(x:x,y:y)
                let start=x.localizedCaseInsensitiveContains("time") ? (values.first?.x ?? 0) : 0
                return values.map { [Double($0.x-start),Double($0.y)] }
            }
            struct Traces: Encodable { let x: String; let y: String; let before: [[Double]]; let after: [[Double]]; let limited: Bool }
            try emit(Traces(x:x,y:y,before:points(before),after:points(after),
                 limited:a.limitedBytes || a.limitedRows || b.limitedBytes || b.limitedRows))
        case "handoff", "launch":
            try arity(2,3)
            let entry=try file(0), attached=try args.count==3 ? log(entry,2) : nil
            let desktop=command=="launch"
            let folder=desktop ? FileManager.default.temporaryDirectory.appendingPathComponent("ECUFileLibraryHandoffs") : url(args[1])
            let runningBundle=Bundle.main.bundleURL
            let sibling=URL(fileURLWithPath:CommandLine.arguments[0]).standardizedFileURL.deletingLastPathComponent()
                .appendingPathComponent("ECUFileLibrary.app")
            let libraryApp=Bundle(url:sibling)?.bundleIdentifier == "local.mapbench.ecu-library" ? sibling : runningBundle
            let returnApp=Bundle(url:libraryApp)?.bundleIdentifier == "local.mapbench.ecu-library" ? libraryApp : nil
            let request=try store.makeMapbenchRequest(entry,in:folder,returnApp:root == nil ? returnApp : nil,log:attached)
            if desktop {
                let app=url(args[1])
                guard Bundle(url:app)?.object(forInfoDictionaryKey:"MapbenchLibraryHandoffVersion") as? Int == 1
                else { throw Failure("Choose a Mapbench app that supports Library handoff.") }
                let process=Process()
                process.executableURL=URL(fileURLWithPath:"/usr/bin/open")
                process.arguments=["-a",app.path,request.path]
                process.standardOutput=FileHandle.standardError
                try process.run()
                process.waitUntilExit()
                guard process.terminationStatus==0 else { throw Failure("Mapbench could not be opened.") }
            }
            try emit(["path":request.path])
        case "save-revision":
            try arity(3)
            let source=try file(0)
            let details=try JSONDecoder().decode(Details.self,from:Data(contentsOf:url(args[2])))
            guard let name=details.name, !name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
                  name.count<=120, (details.notes?.count ?? 0)<=4000, (details.report?.utf8.count ?? 0)<=256*1024
            else { throw Failure("Enter a revision name of up to 120 characters, notes up to 4,000 characters, and a report up to 256 KiB.") }
            try emit(store.add([url(args[1])],parentID:source.parentID ?? source.id,sourceID:source.id,
                               name:name,notes:details.notes ?? "",report:details.report))
        case "export-report":
            try arity(2)
            guard let report=try file(0).report else { throw Failure("No revision report is attached to this file.") }
            try exportNew(url(args[1])) { try report.write(to:$0,atomically:true,encoding:.utf8) }
        case "report":
            try arity(1)
            guard let report=try file(0).report else { throw Failure("No revision report is attached to this file.") }
            try emit(["report":report])
        default: throw Failure("Unknown command. Run eculib --help.")
        }
    }

    private static func url(_ path: String) -> URL {
        URL(fileURLWithPath:path).standardizedFileURL
    }

    private static func emit<T:Encodable>(_ value: T) throws {
        let encoder=JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        encoder.outputFormatting = [.sortedKeys]
        FileHandle.standardOutput.write(try encoder.encode(value))
        FileHandle.standardOutput.write(Data([10]))
    }

    private static func exportNew(_ destination: URL, write: (URL) throws -> Void) throws {
        let temporary=destination.deletingLastPathComponent().appendingPathComponent(".eculib-"+UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:temporary) }
        try write(temporary)
        if Darwin.link(temporary.path,destination.path) != 0 {
            throw POSIXError(POSIXErrorCode(rawValue:errno) ?? .EIO)
        }
        try emit(["path":destination.path])
    }

    private struct Failure: LocalizedError {
        let message: String
        init(_ message: String) { self.message=message }
        var errorDescription: String? { message }
    }
}
