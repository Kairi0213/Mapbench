import Foundation

struct LogPreview {
    static let byteLimit = 1024 * 1024
    static let rowLimit = 5_000
    let text: String
    let rows: [[String]]
    let limitedBytes: Bool
    let limitedRows: Bool

    init(url: URL, filename: String) throws {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        let source = try handle.read(upToCount: Self.byteLimit + 1) ?? Data()
        let bytes = Data(source.prefix(Self.byteLimit))
        limitedBytes = source.count > Self.byteLimit
        let chars: String
        if bytes.starts(with: [0xff, 0xfe]) || bytes.starts(with: [0xfe, 0xff]) {
            guard let decoded = String(data: Data(bytes.prefix(bytes.count - bytes.count % 2)), encoding: .utf16)
            else { throw PreviewError.nonText }
            chars = decoded
        } else {
            guard !bytes.contains(0) else { throw PreviewError.nonText }
            if let decoded = String(data: bytes, encoding: .utf8) { chars = decoded }
            else if limitedBytes, let decoded = (1...3).lazy.compactMap({
                String(data: Data(bytes.dropLast($0)), encoding: .utf8)
            }).first { chars = decoded }
            else if let decoded = String(data: bytes, encoding: .windowsCP1252) { chars = decoded }
            else { throw PreviewError.nonText }
        }
        let clean = chars.hasPrefix("\u{feff}") ? String(chars.dropFirst()) : chars
        guard !clean.unicodeScalars.prefix(4096).contains(where: {
            $0.value < 32 && ![9, 10, 13].contains($0.value)
        }) else { throw PreviewError.nonText }
        text = clean
        let ext = URL(fileURLWithPath: filename).pathExtension.lowercased()
        let candidates: [Character] = ext == "tsv" ? ["\t"] : ["\t", ",", ";"]
        var best: Character?
        var bestScore = 0
        for separator in candidates {
            let sample = Self.parse(clean, separator: separator, limit: 6)
            let widths = sample.map(\.count).filter { $0 > 1 }
            let score = widths.filter { $0 == widths.first }.count
            if score > bestScore { best = separator; bestScore = score }
        }
        if let best, bestScore >= 2 || ext == "csv" || ext == "tsv" {
            let parsed = Self.parse(clean, separator: best, limit: Self.rowLimit + 1)
            rows = Array(parsed.prefix(Self.rowLimit))
            limitedRows = parsed.count > Self.rowLimit
        } else {
            rows = []
            limitedRows = false
        }
    }

    static func parse(_ text: String, separator: Character, limit: Int) -> [[String]] {
        var records: [[String]] = [], record: [String] = [], field = ""
        var quoted = false
        var position = text.startIndex
        while position < text.endIndex && records.count < limit {
            let char = text[position]
            position = text.index(after: position)
            if quoted {
                if char == "\"" {
                    if position < text.endIndex && text[position] == "\"" {
                        field.append(char)
                        position = text.index(after: position)
                    } else { quoted = false }
                } else { field.append(char) }
            } else if char == "\"" && field.isEmpty {
                quoted = true
            } else if char == separator {
                record.append(field)
                field = ""
            } else if char == "\n" || char == "\r" || char == "\r\n" {
                record.append(field)
                if record.count > 1 || !field.isEmpty { records.append(record) }
                record.removeAll(keepingCapacity: true)
                field = ""
            } else { field.append(char) }
        }
        if records.count < limit && (!field.isEmpty || !record.isEmpty) {
            record.append(field)
            records.append(record)
        }
        return records
    }

    enum PreviewError: LocalizedError {
        case nonText
        var errorDescription: String? { "This log uses a format the text viewer cannot read. Export the original file to open it in a compatible app." }
    }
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
