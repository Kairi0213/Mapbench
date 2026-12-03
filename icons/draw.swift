import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

private let size = 1024
private let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!

private func color(_ rgb: UInt32) -> CGColor {
    CGColor(srgbRed: CGFloat(rgb >> 16 & 255) / 255,
            green: CGFloat(rgb >> 8 & 255) / 255,
            blue: CGFloat(rgb & 255) / 255, alpha: 1)
}

private func polygon(_ points: [(CGFloat, CGFloat)], in ctx: CGContext, fill: CGColor) {
    ctx.beginPath()
    ctx.move(to: CGPoint(x: points[0].0, y: points[0].1))
    for (x, y) in points.dropFirst() { ctx.addLine(to: CGPoint(x: x, y: y)) }
    ctx.closePath()
    ctx.setFillColor(fill)
    ctx.fillPath()
}

private func rounded(_ rect: CGRect, radius: CGFloat, in ctx: CGContext, fill: CGColor) {
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
    ctx.setFillColor(fill)
    ctx.fillPath()
}

private func suite(in ctx: CGContext) {
    polygon([(17, 72), (19, 30), (26, 30), (33, 54), (39, 30), (47, 30),
             (45, 72), (37, 72), (38, 49), (32, 67), (27, 67), (23, 49), (24, 72)],
            in: ctx, fill: color(0xf8f2e4))
    rounded(CGRect(x: 51, y: 30, width: 31, height: 23), radius: 9, in: ctx, fill: color(0xffb84e))
    rounded(CGRect(x: 51, y: 49, width: 33, height: 23), radius: 9, in: ctx, fill: color(0xffb84e))
    rounded(CGRect(x: 51, y: 30, width: 10, height: 42), radius: 2, in: ctx, fill: color(0xffb84e))
    rounded(CGRect(x: 62, y: 38, width: 11, height: 7), radius: 3, in: ctx, fill: color(0x28251c))
    rounded(CGRect(x: 62, y: 56, width: 12, height: 8), radius: 3, in: ctx, fill: color(0x28251c))
}

private func mapbench(in ctx: CGContext) {
    rounded(CGRect(x: 21, y: 22, width: 58, height: 58), radius: 7, in: ctx, fill: color(0x675342))
    let grid: [[UInt32]] = [
        [0x9b6244, 0xcb7647, 0xffaa55],
        [0xb77b4e, 0xf6a04d, 0xffce73],
        [0xe8a157, 0xffc167, 0xffe6ac]
    ]
    for (row, cells) in grid.enumerated() {
        for (col, value) in cells.enumerated() {
            rounded(CGRect(x: 26 + CGFloat(col) * 17, y: 27 + CGFloat(row) * 17,
                           width: 14, height: 14), radius: 2, in: ctx, fill: color(value))
        }
    }
}

private func library(in ctx: CGContext) {
    rounded(CGRect(x: 26, y: 26, width: 54, height: 43), radius: 5, in: ctx, fill: color(0x54766e))
    rounded(CGRect(x: 21, y: 33, width: 54, height: 43), radius: 5, in: ctx, fill: color(0x84a99a))
    polygon([(19, 38), (37, 38), (43, 45), (70, 45), (70, 78), (19, 78)],
            in: ctx, fill: color(0xc1e6d6))
    rounded(CGRect(x: 16, y: 45, width: 57, height: 34), radius: 5, in: ctx, fill: color(0xc1e6d6))
    rounded(CGRect(x: 24, y: 62, width: 26, height: 5), radius: 2.5, in: ctx, fill: color(0x45695c))
}

private func png(_ image: CGImage) throws -> Data {
    let buffer = NSMutableData()
    let target = CGImageDestinationCreateWithData(buffer, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(target, image, nil)
    guard CGImageDestinationFinalize(target) else { throw CocoaError(.fileWriteUnknown) }
    return buffer as Data
}

private func resized(_ image: CGImage, to edge: Int) -> CGImage {
    if edge == image.width { return image }
    let ctx = CGContext(data: nil, width: edge, height: edge, bitsPerComponent: 8, bytesPerRow: edge * 4,
                        space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: edge, height: edge))
    return ctx.makeImage()!
}

private func appendSize(_ size: Int, to data: inout Data) {
    var count = UInt32(size).bigEndian
    withUnsafeBytes(of: &count) { data.append(contentsOf: $0) }
}

private func writeAssets(_ image: CGImage, named name: String, in directory: URL) throws {
    let edges = [("icp4", 16), ("icp5", 32), ("icp6", 64), ("ic07", 128), ("ic08", 256), ("ic09", 512), ("ic10", 1024)]
    var chunks = Data()
    for (type, edge) in edges {
        let data = try png(resized(image, to: edge))
        chunks.append(contentsOf: type.utf8)
        appendSize(data.count + 8, to: &chunks)
        chunks.append(data)
        if edge == 256 { try data.write(to: directory.appendingPathComponent(name + ".png")) }
    }
    var icns = Data("icns".utf8)
    appendSize(chunks.count + 8, to: &icns)
    icns.append(chunks)
    try icns.write(to: directory.appendingPathComponent(name + ".icns"))
}

private func draw(_ name: String, edge: UInt32, shades: [UInt32], motif: (CGContext) -> Void, in directory: URL) throws {
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
                        space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.translateBy(x: 0, y: CGFloat(size))
    ctx.scaleBy(x: CGFloat(size)/100, y: -CGFloat(size)/100)

    let shell = CGRect(x: 6, y: 6, width: 88, height: 88)
    let shape = CGPath(roundedRect: shell, cornerWidth: 19, cornerHeight: 19, transform: nil)
    ctx.saveGState()
    ctx.addPath(shape)
    ctx.clip()
    let gradient = CGGradient(colorsSpace: colorSpace, colors: shades.map(color) as CFArray, locations: nil)!
    ctx.drawLinearGradient(gradient, start: CGPoint(x: 12, y: 10), end: CGPoint(x: 84, y: 94), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    ctx.restoreGState()
    ctx.addPath(shape)
    ctx.setStrokeColor(color(edge))
    ctx.setLineWidth(2)
    ctx.strokePath()
    motif(ctx)

    try writeAssets(ctx.makeImage()!, named: name, in: directory)
}

let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
try draw("suite", edge: 0xe7a747, shades: [0x372d20, 0x191913], motif: suite, in: output)
try draw("mapbench", edge: 0xd78148, shades: [0x412d24, 0x1d1b19], motif: mapbench, in: output)
try draw("library", edge: 0x8ac7b2, shades: [0x31443f, 0x171f20], motif: library, in: output)
