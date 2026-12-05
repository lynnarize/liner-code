// Draws Liner Code's app icon: the forward-slanted (-22 deg) interlocking L/ ribbon mark
// (site/public/brand/logo-duotone.svg) on a superellipse squircle tile — Paper Light with an
// Obsidian/Cobalt mark in light mode, and Obsidian + Electric Cobalt fluid shader with translucent
// frosted-glass ribbons in dark mode — into an .iconset that iconutil turns into AppIcon.icns
// (and scripts/make-ico.ts into Windows' .ico).
// Usage: swift scripts/make-icon.swift <out.iconset> [light|dark]
//        swift scripts/make-icon.swift <out.png> [light|dark] [px]    one image, 1024 px unless px says
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
let out = URL(fileURLWithPath: args.count > 1 ? args[1] : "AppIcon.iconset")
let dark = args.count > 2 && args[2] == "dark"

func rgb(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat(hex >> 16 & 0xFF) / 255, green: CGFloat(hex >> 8 & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: alpha)
}

let tileLight = rgb(0xF5F7FA)
let tileDark = rgb(0x0B0C11)
let edge = dark ? rgb(0xFFFFFF, 0.14) : rgb(0x0A0B0D, 0.09)
let ink = rgb(0x0A0B0D)
let cobalt = rgb(0x0055FF, 0.84)

func drawRadial(_ ctx: CGContext, _ space: CGColorSpace, center: CGPoint, radius: CGFloat, stops: [(CGFloat, CGColor)]) {
    let colors = stops.map { $0.1 } as CFArray
    let locs = stops.map { $0.0 }
    guard let grad = CGGradient(colorsSpace: space, colors: colors, locations: locs) else { return }
    ctx.drawRadialGradient(grad, startCenter: center, startRadius: 0, endCenter: center, endRadius: radius, options: [.drawsAfterEndLocation])
}

func makeLPath() -> CGPath {
    let c: CGFloat = 0.55228475
    let p = CGMutablePath()
    func arc(_ x0: CGFloat, _ y0: CGFloat, _ cx: CGFloat, _ cy: CGFloat, _ x1: CGFloat, _ y1: CGFloat) {
        let tx = x0 + x1 - cx, ty = y0 + y1 - cy
        p.addCurve(
            to: CGPoint(x: x1, y: y1),
            control1: CGPoint(x: x0 + c * (tx - x0), y: y0 + c * (ty - y0)),
            control2: CGPoint(x: x1 + c * (tx - x1), y: y1 + c * (ty - y1))
        )
    }
    p.move(to: CGPoint(x: 17.6, y: 12))
    p.addLine(to: CGPoint(x: 22.9, y: 12))
    arc(22.9, 12, 22.9, 14.6, 25.5, 14.6)
    p.addLine(to: CGPoint(x: 25.5, y: 40))
    arc(25.5, 40, 27, 40, 27, 41.5)
    p.addLine(to: CGPoint(x: 46.4, y: 41.5))
    arc(46.4, 41.5, 46.4, 44.1, 49, 44.1)
    p.addLine(to: CGPoint(x: 49, y: 49.4))
    arc(49, 49.4, 46.4, 49.4, 46.4, 52)
    p.addLine(to: CGPoint(x: 18, y: 52))
    arc(18, 52, 18, 49, 15, 49)
    p.addLine(to: CGPoint(x: 15, y: 14.6))
    arc(15, 14.6, 17.6, 14.6, 17.6, 12)
    p.closeSubpath()
    return p
}

func draw(_ px: Int) -> Data? {
    let s = CGFloat(px)
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    guard let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    // Draw on the 1024 grid with y down, as the SVGs are written; shadows stay in pixels, y up.
    ctx.translateBy(x: 0, y: s)
    ctx.scaleBy(x: s / 1024, y: -s / 1024)

    // The tile: |x|^5 + |y|^5 = 412^5 round (512, 512).
    let shape = CGMutablePath()
    for i in 0..<720 {
        let t = CGFloat(i) / 720 * 2 * .pi
        let c = cos(t), n = sin(t)
        let p = CGPoint(x: 512 + 412 * (c < 0 ? -1 : 1) * pow(abs(c), 0.4), y: 512 + 412 * (n < 0 ? -1 : 1) * pow(abs(n), 0.4))
        if i == 0 { shape.move(to: p) } else { shape.addLine(to: p) }
    }
    shape.closeSubpath()

    // Drop shadow and base tile fill.
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.012), blur: s * 0.03, color: rgb(0x000000, dark ? 0.36 : 0.24))
    ctx.addPath(shape)
    ctx.setFillColor(dark ? tileDark : tileLight)
    ctx.fillPath()
    ctx.restoreGState()

    // Clipped surface shader inside the squircle tile.
    ctx.saveGState()
    ctx.addPath(shape)
    ctx.clip()
    if dark {
        drawRadial(ctx, space, center: CGPoint(x: 298, y: 380), radius: 540, stops: [
            (0.0, rgb(0x1E6BFF, 0.94)),
            (0.52, rgb(0x0055FF, 0.46)),
            (1.0, rgb(0x0B0C11, 0.0)),
        ])
        drawRadial(ctx, space, center: CGPoint(x: 776, y: 726), radius: 478, stops: [
            (0.0, rgb(0x0055FF, 0.84)),
            (0.60, rgb(0x0C2A6E, 0.28)),
            (1.0, rgb(0x0B0C11, 0.0)),
        ])
        drawRadial(ctx, space, center: CGPoint(x: 364, y: 694), radius: 314, stops: [
            (0.0, rgb(0xFF3B1F, 0.24)),
            (1.0, rgb(0x0B0C11, 0.0)),
        ])
        let wave = CGMutablePath()
        wave.move(to: CGPoint(x: 60, y: 370))
        wave.addCurve(to: CGPoint(x: 560, y: 634), control1: CGPoint(x: 254, y: 325), control2: CGPoint(x: 367, y: 560))
        wave.addCurve(to: CGPoint(x: 980, y: 686), control1: CGPoint(x: 730, y: 698), control2: CGPoint(x: 850, y: 615))
        wave.addLine(to: CGPoint(x: 980, y: 980))
        wave.addLine(to: CGPoint(x: 60, y: 980))
        wave.closeSubpath()
        ctx.addPath(wave)
        ctx.setFillColor(rgb(0x0055FF, 0.22))
        ctx.fillPath()
    } else {
        drawRadial(ctx, space, center: CGPoint(x: 742, y: 282), radius: 590, stops: [
            (0.0, rgb(0xDCE8FF, 0.88)),
            (0.65, rgb(0xF4F6FA, 0.20)),
            (1.0, rgb(0xFFFFFF, 0.0)),
        ])
    }

    // The L/ mark: 64-unit grid scaled by 10.3, optically centered (+4 units) and skewed -22 deg.
    let k: CGFloat = 10.3
    let skew = CGFloat(tan(-22.0 * Double.pi / 180.0))
    ctx.saveGState()
    ctx.translateBy(x: 512 + 4 * k, y: 512)
    ctx.scaleBy(x: k, y: k)
    ctx.concatenate(CGAffineTransform(a: 1, b: 0, c: skew, d: 1, tx: 0, ty: 0))
    ctx.translateBy(x: -32, y: -32)

    let lPath = makeLPath()
    let slashPath = CGPath(roundedRect: CGRect(x: 30.5, y: 12, width: 10.5, height: 40), cornerWidth: 2.6, cornerHeight: 2.6, transform: nil)

    if dark {
        ctx.saveGState()
        ctx.addPath(lPath)
        ctx.clip()
        if let gL = CGGradient(colorsSpace: space, colors: [rgb(0xFFFFFF, 0.92), rgb(0xDCE8FF, 0.68)] as CFArray, locations: [0, 1]) {
            ctx.drawLinearGradient(gL, start: CGPoint(x: 14, y: 10), end: CGPoint(x: 50, y: 54), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
        ctx.restoreGState()

        ctx.saveGState()
        ctx.addPath(slashPath)
        ctx.clip()
        if let gS = CGGradient(colorsSpace: space, colors: [rgb(0xE6F0FF, 0.60), rgb(0x9AC0FF, 0.38)] as CFArray, locations: [0, 1]) {
            ctx.drawLinearGradient(gS, start: CGPoint(x: 30, y: 10), end: CGPoint(x: 42, y: 54), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        }
        ctx.restoreGState()
    } else {
        ctx.addPath(lPath)
        ctx.setFillColor(ink)
        ctx.fillPath()

        ctx.addPath(slashPath)
        ctx.setFillColor(cobalt)
        ctx.fillPath()
    }
    ctx.restoreGState()
    ctx.restoreGState()

    // Crisp hairline border on the squircle.
    ctx.addPath(shape)
    ctx.setStrokeColor(edge)
    ctx.setLineWidth(3)
    ctx.strokePath()

    guard let image = ctx.makeImage() else { return nil }
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dest, image, nil)
    return CGImageDestinationFinalize(dest) ? data as Data : nil
}

if out.pathExtension == "png" {
    try? FileManager.default.createDirectory(at: out.deletingLastPathComponent(), withIntermediateDirectories: true)
    let px = args.count > 3 ? Int(args[3]) ?? 1024 : 1024
    guard let data = draw(px) else { fatalError("couldn't draw the icon") }
    try data.write(to: out)
} else {
    try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
    for (base, scales) in [(16, [1, 2]), (32, [1, 2]), (128, [1, 2]), (256, [1, 2]), (512, [1, 2])] {
        for sc in scales {
            let name = sc == 1 ? "icon_\(base)x\(base).png" : "icon_\(base)x\(base)@2x.png"
            if let data = draw(base * sc) { try data.write(to: out.appendingPathComponent(name)) }
        }
    }
}
print("wrote \(out.path)")
