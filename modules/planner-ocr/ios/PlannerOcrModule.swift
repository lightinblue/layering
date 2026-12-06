import ExpoModulesCore
import ImageIO
import UIKit
import Vision

enum PlannerOcrError: Error, LocalizedError {
  case invalidUri(String)
  case imageLoadFailed
  case recognitionFailed(String)

  var errorDescription: String? {
    switch self {
    case .invalidUri(let message):
      return message
    case .imageLoadFailed:
      return "Could not load image for OCR."
    case .recognitionFailed(let message):
      return message
    }
  }
}

/**
 * On-device planner OCR via Apple Vision.
 * Prefers Korean (+ English) recognition; never uploads the image.
 */
public class PlannerOcrModule: Module {
  private let maxImageDimension = 2200

  public func definition() -> ModuleDefinition {
    Name("PlannerOcr")

    Function("isAvailable") { () -> Bool in
      true
    }

    AsyncFunction("recognizeText") { (uri: String) throws -> [String: Any] in
      try self.recognizeText(uri: uri)
    }
  }

  private func recognizeText(uri: String) throws -> [String: Any] {
    let trimmed = uri.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else {
      throw PlannerOcrError.invalidUri("Image URI must not be empty.")
    }

    let imageURL = try resolveImageURL(from: trimmed)
    let (cgImage, orientation) = try loadCGImage(from: imageURL)

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    // Korean handwritten + printed planners; English as fallback for dates/pages.
    if #available(iOS 16.0, *) {
      request.recognitionLanguages = ["ko-KR", "en-US"]
      request.automaticallyDetectsLanguage = true
    } else {
      request.recognitionLanguages = ["ko-KR", "en-US"]
    }

    let handler = VNImageRequestHandler(
      cgImage: cgImage,
      orientation: orientation,
      options: [:]
    )
    do {
      try handler.perform([request])
    } catch {
      throw PlannerOcrError.recognitionFailed(error.localizedDescription)
    }

    let observations = (request.results as? [VNRecognizedTextObservation] ?? [])
      .sorted { lhs, rhs in
        // Vision bbox origin is bottom-left; sort top→bottom, then left→right.
        if abs(lhs.boundingBox.minY - rhs.boundingBox.minY) > 0.02 {
          return lhs.boundingBox.minY > rhs.boundingBox.minY
        }
        return lhs.boundingBox.minX < rhs.boundingBox.minX
      }

    let blocks: [[String: Any]] = observations.compactMap { observation in
      guard let candidate = observation.topCandidates(1).first else { return nil }
      var block: [String: Any] = ["text": candidate.string]
      block["confidence"] = Double(candidate.confidence)
      return block
    }

    let fullText = blocks
      .compactMap { $0["text"] as? String }
      .joined(separator: "\n")

    return [
      "text": fullText,
      "blocks": blocks,
    ]
  }

  private func resolveImageURL(from uri: String) throws -> URL {
    if let url = URL(string: uri), let scheme = url.scheme, !scheme.isEmpty {
      return url
    }
    let fileURL = URL(fileURLWithPath: uri)
    guard FileManager.default.fileExists(atPath: fileURL.path) else {
      throw PlannerOcrError.invalidUri("Unable to resolve image URL: \(uri)")
    }
    return fileURL
  }

  private func loadCGImage(from url: URL) throws -> (CGImage, CGImagePropertyOrientation) {
    let sourceOptions: [CFString: Any] = [kCGImageSourceShouldCache: false]
    guard let source = CGImageSourceCreateWithURL(url as CFURL, sourceOptions as CFDictionary) else {
      throw PlannerOcrError.imageLoadFailed
    }

    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let orientationRaw = properties?[kCGImagePropertyOrientation] as? UInt32
    let orientation = CGImagePropertyOrientation(rawValue: orientationRaw ?? 1) ?? .up

    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxImageDimension,
      kCGImageSourceShouldCacheImmediately: true,
    ]

    guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw PlannerOcrError.imageLoadFailed
    }
    return (cgImage, orientation)
  }
}
