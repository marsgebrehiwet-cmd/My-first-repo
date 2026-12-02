import SwiftUI
import UIKit
import Vision
import VisionKit

/// The lens: Apple's document camera finds the receipt's edges, flattens it and lets you scan several at once.
struct DocumentScanner: UIViewControllerRepresentable {
    var onFinish: ([UIImage]) -> Void

    static var isAvailable: Bool { VNDocumentCameraViewController.isSupported }

    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let vc = VNDocumentCameraViewController()
        vc.delegate = context.coordinator
        return vc
    }

    func updateUIViewController(_ vc: VNDocumentCameraViewController, context: Context) {}

    final class Coordinator: NSObject, VNDocumentCameraViewControllerDelegate {
        let onFinish: ([UIImage]) -> Void
        init(onFinish: @escaping ([UIImage]) -> Void) { self.onFinish = onFinish }

        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
            onFinish((0..<scan.pageCount).map { scan.imageOfPage(at: $0) })
        }
        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) { onFinish([]) }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) { onFinish([]) }
    }
}

enum ImageTools {
    /// Longest side ≤ 2000 px, JPEG quality 0.75: readable for the AI, small to upload.
    static func jpeg(_ image: UIImage, maxSide: CGFloat = 2000) -> Data? {
        let s = image.size
        let scale = min(1, maxSide / max(s.width, s.height))
        let target = CGSize(width: (s.width * scale).rounded(), height: (s.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let img = UIGraphicsImageRenderer(size: target, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: target)) }
        return img.jpegData(compressionQuality: 0.75)
    }
}

/// Reads the total on the phone itself (no internet, no AI) — used when the AI is not reachable.
enum OnDeviceOCR {
    static func readTotal(_ image: UIImage) async -> Double? {
        guard let cg = image.cgImage else { return nil }
        let lines: [String] = await withCheckedContinuation { cont in
            let once = Once()
            let req = VNRecognizeTextRequest { req, _ in
                let found = (req.results as? [VNRecognizedTextObservation])?.compactMap { $0.topCandidates(1).first?.string } ?? []
                once.run { cont.resume(returning: found) }
            }
            req.recognitionLevel = .accurate
            req.usesLanguageCorrection = false
            req.recognitionLanguages = ["fr-FR", "de-DE", "en-GB"]
            DispatchQueue.global(qos: .userInitiated).async {
                do { try VNImageRequestHandler(cgImage: cg, options: [:]).perform([req]) }
                catch { once.run { cont.resume(returning: []) } }
            }
        }
        return parseTotal(lines)
    }

    static func parseTotal(_ lines: [String]) -> Double? {
        let keys = ["TOTAL", "TOTAAL", "SUMME", "GESAMT", "MONTANT", "A PAYER", "À PAYER", "ZU ZAHLEN", "BETRAG"]
        let amounts = { (s: String) -> [Double] in
            let re = try? NSRegularExpression(pattern: "(\\d{1,5})[.,](\\d{2})(?!\\d)")
            let ns = s as NSString
            return re?.matches(in: s, range: NSRange(location: 0, length: ns.length)).compactMap { m in
                Double(ns.substring(with: m.range(at: 1)) + "." + ns.substring(with: m.range(at: 2)))
            } ?? []
        }
        for (i, line) in lines.enumerated().reversed() {
            let u = line.uppercased()
            guard keys.contains(where: { u.contains($0) }), !u.contains("SOUS") && !u.contains("SUB") else { continue }
            if let v = amounts(line).last { return v }
            if i + 1 < lines.count, let v = amounts(lines[i + 1]).first { return v }
        }
        return lines.flatMap(amounts).max()
    }
}

/// Makes sure a continuation is resumed exactly once.
final class Once: @unchecked Sendable {
    private var done = false
    private let lock = NSLock()
    func run(_ f: () -> Void) {
        lock.lock(); defer { lock.unlock() }
        guard !done else { return }
        done = true
        f()
    }
}
