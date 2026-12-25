// Reads text and its position from a screenshot with Apple's Vision framework (macOS only).
// Also writes an sRGB copy: iPhone screenshots are often Display P3, and raw P3 numbers are not comparable with web colors.
import Foundation
import ImageIO
import Vision

func fail(_ message: String) -> Never { FileHandle.standardError.write(Data((message + "\n").utf8)); exit(2) }

let args = CommandLine.arguments
guard args.count == 3,
      let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fail("cannot read the image") }
let (w, h) = (image.width, image.height)
guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { fail("cannot convert colors") }
context.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
guard let converted = context.makeImage(),
      let file = CGImageDestinationCreateWithURL(URL(fileURLWithPath: args[2]) as CFURL, "public.png" as CFString, 1, nil) else { fail("cannot write the image") }
CGImageDestinationAddImage(file, converted, nil)
guard CGImageDestinationFinalize(file) else { fail("cannot write the image") }

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
do { try VNImageRequestHandler(cgImage: converted).perform([request]) } catch { fail("text recognition failed: \(error.localizedDescription)") }
let items: [[String: Any]] = (request.results ?? []).compactMap { line in
  guard let best = line.topCandidates(1).first else { return nil }
  let box = line.boundingBox
  return ["text": best.string, "confidence": Double(best.confidence),
          "x": box.minX * Double(w), "y": (1 - box.maxY) * Double(h), "w": box.width * Double(w), "h": box.height * Double(h)]
}
print(String(data: try! JSONSerialization.data(withJSONObject: ["profile": image.colorSpace?.name as String? ?? "unknown", "items": items]), encoding: .utf8)!)
