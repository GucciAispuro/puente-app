// The AI Micro's helper for Puente (macOS).
//
// Opens the keyboard's vendor channel (VID 0x303A, PID 0x8360, usage page 0xFF00)
// with IOKit and connects it to Puente over stdin/stdout, one JSON line per message:
//
//   out:  {"t":"connected","transport":"USB"}  {"t":"disconnected"}
//         {"t":"in","hex":"0602..."}           {"t":"error","message":"..."}
//   in:   {"t":"out","hex":"02..."}            (an output report, ID 6)
//         {"t":"key","key":"fn","down":true}   (hold or release the fn key, the globe key)
//
// It does not interpret the protocol: server/micro/*.mjs does that, and it also lets
// only the allowed commands out. It exits when Puente closes its stdin.
//
// Build: npm run micro:build   (swiftc, which comes with Xcode's Command Line Tools)

import Foundation
import IOKit
import IOKit.hid
import ApplicationServices

let vendorID = 0x303A
let productID = 0x8360
let vendorUsagePage = 0xFF00
let reportID: CFIndex = 6
let maxReport = 64

setvbuf(stdout, nil, _IOLBF, 0)

func say(_ obj: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: obj),
          let line = String(data: data, encoding: .utf8) else { return }
    print(line)
}

func hex(_ bytes: UnsafePointer<UInt8>, _ count: Int) -> String {
    var s = ""
    s.reserveCapacity(count * 2)
    for i in 0..<count { s += String(format: "%02x", bytes[i]) }
    return s
}

func bytes(fromHex hex: String) -> [UInt8]? {
    let chars = Array(hex.utf8)
    guard chars.count % 2 == 0, chars.count <= maxReport * 2, !chars.isEmpty else { return nil }
    var out = [UInt8]()
    out.reserveCapacity(chars.count / 2)
    var i = 0
    while i < chars.count {
        guard let b = UInt8(String(decoding: chars[i..<i + 2], as: UTF8.self), radix: 16) else { return nil }
        out.append(b)
        i += 2
    }
    return out
}

/// True when this HID interface is the vendor channel (and not the keyboard or consumer one).
func isVendorChannel(_ device: IOHIDDevice) -> Bool {
    if let primary = IOHIDDeviceGetProperty(device, kIOHIDPrimaryUsagePageKey as CFString) as? Int, primary == vendorUsagePage {
        return true
    }
    if let pairs = IOHIDDeviceGetProperty(device, kIOHIDDeviceUsagePairsKey as CFString) as? [[String: Any]] {
        return pairs.contains { ($0[kIOHIDDeviceUsagePageKey] as? Int) == vendorUsagePage }
    }
    return false
}

final class Pad {
    let manager: IOHIDManager
    var device: IOHIDDevice?
    let inbox = UnsafeMutablePointer<UInt8>.allocate(capacity: maxReport)

    init() {
        manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
    }

    func start() {
        // Without the Input Monitoring permission, macOS does not let the keyboard be opened.
        if IOHIDCheckAccess(kIOHIDRequestTypeListenEvent) != kIOHIDAccessTypeGranted {
            _ = IOHIDRequestAccess(kIOHIDRequestTypeListenEvent)
        }
        let match: [String: Any] = [kIOHIDVendorIDKey: vendorID, kIOHIDProductIDKey: productID]
        IOHIDManagerSetDeviceMatching(manager, match as CFDictionary)
        let me = Unmanaged.passUnretained(self).toOpaque()
        IOHIDManagerRegisterDeviceMatchingCallback(manager, { ctx, _, _, dev in
            Unmanaged<Pad>.fromOpaque(ctx!).takeUnretainedValue().attach(dev)
        }, me)
        IOHIDManagerRegisterDeviceRemovalCallback(manager, { ctx, _, _, dev in
            Unmanaged<Pad>.fromOpaque(ctx!).takeUnretainedValue().detach(dev)
        }, me)
        IOHIDManagerScheduleWithRunLoop(manager, CFRunLoopGetMain(), CFRunLoopMode.defaultMode.rawValue)
        let opened = IOHIDManagerOpen(manager, IOOptionBits(kIOHIDOptionsTypeNone))
        if opened != kIOReturnSuccess {
            say(["t": "error", "message": "Could not open the keyboard (\(opened)). Give Puente the Input Monitoring permission in System Settings > Privacy & Security."])
        }
    }

    func attach(_ dev: IOHIDDevice) {
        guard device == nil, isVendorChannel(dev) else { return }
        device = dev
        let me = Unmanaged.passUnretained(self).toOpaque()
        IOHIDDeviceRegisterInputReportCallback(dev, inbox, maxReport, { ctx, _, _, _, _, report, length in
            let n = max(0, min(Int(length), maxReport))
            if n > 0 { say(["t": "in", "hex": hex(report, n)]) }
            _ = ctx
        }, me)
        let transport = IOHIDDeviceGetProperty(dev, kIOHIDTransportKey as CFString) as? String ?? "USB"
        say(["t": "connected", "transport": transport])
    }

    func detach(_ dev: IOHIDDevice) {
        guard let current = device, CFEqual(current, dev) else { return }
        device = nil
        say(["t": "disconnected"])
    }

    func write(_ report: [UInt8]) {
        guard let dev = device else { return }
        let result = report.withUnsafeBufferPointer { buf in
            IOHIDDeviceSetReport(dev, kIOHIDReportTypeOutput, reportID, buf.baseAddress!, buf.count)
        }
        if result != kIOReturnSuccess {
            say(["t": "error", "message": "The keyboard did not accept a report (\(result))."])
        }
    }
}

var askedAccessibility = false

/// Presses or releases the fn key (the globe key), as if it were the one on the Mac's keyboard.
/// That way the microphone key does what that key does: dictate with Granola or with macOS.
func pressFn(_ down: Bool) {
    guard AXIsProcessTrusted() else {
        if !askedAccessibility {
            askedAccessibility = true
            let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            _ = AXIsProcessTrustedWithOptions(options)
        }
        if down { say(["t": "error", "message": "To dictate with the micro, give Puente the Accessibility permission in System Settings > Privacy & Security."]) }
        return
    }
    let source = CGEventSource(stateID: .hidSystemState)
    guard let event = CGEvent(keyboardEventSource: source, virtualKey: 0x3F, keyDown: down) else { return }
    event.type = .flagsChanged
    event.flags = down ? .maskSecondaryFn : []
    event.post(tap: .cghidEventTap)
}

let pad = Pad()
pad.start()

// What Puente sends arrives on stdin; it is written on the main thread, where IOKit lives.
Thread.detachNewThread {
    while let line = readLine() {
        guard let data = line.data(using: .utf8),
              let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        if msg["t"] as? String == "key", msg["key"] as? String == "fn", let down = msg["down"] as? Bool {
            DispatchQueue.main.async { pressFn(down) }
            continue
        }
        guard msg["t"] as? String == "out",
              let h = msg["hex"] as? String,
              let report = bytes(fromHex: h) else { continue }
        DispatchQueue.main.async { pad.write(report) }
    }
    // Puente closed: there is no one left to tell.
    exit(0)
}

CFRunLoopRun()
