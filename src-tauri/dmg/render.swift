// Run with "swift src-tauri/dmg/render.swift" on macOS. Finder supplies both icons and labels.
import AppKit

let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
let config = try JSONDecoder().decode(Config.self, from: Data(contentsOf:
    folder.deletingLastPathComponent().appendingPathComponent("tauri.conf.json")))
struct Config: Decodable {
    struct Layout: Decodable {
        let windowSize: Size
        let appPosition, applicationFolderPosition: Point
        struct Size: Decodable { let width, height: Int }
        struct Point: Decodable { let x, y: CGFloat }
    }
    struct Bundle: Decodable {
        struct Mac: Decodable { let dmg: Layout }
        let macOS: Mac
    }
    let bundle: Bundle
}
let layout = config.bundle.macOS.dmg
let width = layout.windowSize.width, height = layout.windowSize.height
let center = CGFloat(width) / 2
let ink = NSColor(srgbRed: 0.06, green: 0.22, blue: 0.21, alpha: 1)
let muted = NSColor(srgbRed: 0.24, green: 0.34, blue: 0.34, alpha: 1)
let teal = NSColor(srgbRed: 0.07, green: 0.41, blue: 0.37, alpha: 1)
let mint = NSColor(srgbRed: 0.88, green: 0.95, blue: 0.93, alpha: 1)

func label(_ text: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat,
           _ weight: NSFont.Weight, _ color: NSColor, centered: Bool = false) {
    let line = NSAttributedString(string: text, attributes: [
        .font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color
    ])
    let left = centered ? x - line.size().width / 2 : x
    precondition(left >= 0 && left + line.size().width <= CGFloat(width) - 24, text)
    line.draw(at: NSPoint(x: left, y: y))
}

func box(_ rect: NSRect, _ radius: CGFloat, _ color: NSColor) {
    color.setFill()
    NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius).fill()
}

func drawGuide() {
    let canvas = NSRect(x: 0, y: 0, width: width, height: height)
    NSGradient(starting: mint, ending: NSColor(white: 0.97, alpha: 1))!.draw(in: canvas, angle: 90)
    label("Drag Finch to Applications", center, 17, 23, .bold, ink, centered: true)
    label("When copying finishes, open Finch from Applications.", center, 50, 14, .regular, muted, centered: true)

    // Leave space below the 128 pt icons for localized Finder labels.
    box(NSRect(x: 28, y: 86, width: width - 56, height: 188), 22, .white)
    let y = layout.appPosition.y
    let target = layout.applicationFolderPosition
    let outline = NSBezierPath(roundedRect: NSRect(x: target.x - 69, y: target.y - 67,
        width: 138, height: 134), xRadius: 28, yRadius: 28)
    mint.withAlphaComponent(0.4).setFill()
    outline.fill()
    teal.withAlphaComponent(0.45).setStroke()
    outline.lineWidth = 1.5
    outline.setLineDash([6, 5], count: 2, phase: 0)
    outline.stroke()

    // Echo Finch's recording waveform in the drag arrow.
    for (i, h) in [4, 10, 22, 13, 34, 18, 8, 14, 6].enumerated() {
        box(NSRect(x: center - 66 + CGFloat(i * 7), y: y - CGFloat(h) / 2,
                   width: 4, height: CGFloat(h)), 2, teal.withAlphaComponent(0.3 + CGFloat(i) * 0.08))
    }
    let arrow = NSBezierPath()
    arrow.move(to: NSPoint(x: center + 1, y: y))
    arrow.line(to: NSPoint(x: center + 63, y: y))
    arrow.relativeLine(to: NSPoint(x: -12, y: -12))
    arrow.relativeMove(to: NSPoint(x: 12, y: 12))
    arrow.relativeLine(to: NSPoint(x: -12, y: 12))
    arrow.lineWidth = 4
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    teal.setStroke()
    arrow.stroke()

    // Finder's title bar can consume the bottom 32 pt of the background.
    box(NSRect(x: 28, y: 290, width: width - 56, height: 118), 20, .white)
    box(NSRect(x: 50, y: 327, width: 44, height: 44), 12, mint)
    let shield = NSImage(systemSymbolName: "shield", accessibilityDescription: nil)!
    shield.draw(in: NSRect(x: 60, y: 335, width: 24, height: 28))
    label("If macOS can’t verify Finch", 112, 304, 16, .semibold, ink)
    label("Finch isn’t notarized yet. Continue only if you trust this download.", 112, 327, 14, .regular, muted)
    label("System Settings   ›   Privacy & Security   ›   Open Anyway", 112, 351, 15, .semibold, teal)
    label("Scroll down to find Finch. Click Open to confirm when prompted.", 112, 377, 14, .regular, muted)
}

let reps = [1, 2].map { scale -> NSBitmapImageRep in
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width * scale,
        pixelsHigh: height * scale, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
        isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    let context = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.current = NSGraphicsContext(cgContext: context.cgContext, flipped: true)
    context.cgContext.translateBy(x: 0, y: CGFloat(height * scale))
    context.cgContext.scaleBy(x: CGFloat(scale), y: -CGFloat(scale))
    drawGuide()
    NSGraphicsContext.restoreGraphicsState()
    rep.size = NSSize(width: width, height: height)
    return rep
}
let tiff = NSBitmapImageRep.tiffRepresentationOfImageReps(in: reps, using: .lzw, factor: 1)!
try tiff.write(to: folder.appendingPathComponent("background.tiff"))
