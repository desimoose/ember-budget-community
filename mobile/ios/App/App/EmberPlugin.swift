import Capacitor
import CryptoKit
import Foundation
import LocalAuthentication
import Security
import UIKit

/// The few things a web view cannot do: real file saves, a private safety copy, and biometrics.
/// Same names and answers as EmberPlugin.java, so the screens do not care which phone they are on.
@objc(EmberPlugin)
public class EmberPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "EmberPlugin"
    public let jsName = "Ember"
    public let pluginMethods: [CAPPluginMethod] = [
        "saveFile", "writeCopy", "readCopy", "removeCopy", "archive", "readArchive", "removeArchive",
        "biometricStatus", "biometricEnroll", "biometricUnlock", "biometricRemove"
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    // One queue, so ledger copies are written in the order they were made.
    private let disk = DispatchQueue(label: "ember.disk")
    private var saving: (call: CAPPluginCall, file: URL, bytes: Data)?

    private struct Failure: Error { let message: String }

    // MARK: Files the person saves

    @objc func saveFile(_ call: CAPPluginCall) {
        guard let text = call.getString("data") else { return call.reject("Nothing to save.") }
        // Only the last part of the name is used, so a name can never point outside the folder.
        let name = ((call.getString("name") ?? "Ember") as NSString).lastPathComponent
        let bytes = Data(text.utf8)
        DispatchQueue.main.async {
            guard self.saving == nil else { return call.reject("Another file is being saved.") }
            guard let screen = self.bridge?.viewController else { return call.reject("Ember is not ready.") }
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            let file = folder.appendingPathComponent(name)
            do {
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                try bytes.write(to: file, options: [.atomic, .completeFileProtection])
            } catch {
                return call.reject("There is not enough free storage to make that file.")
            }
            self.saving = (call, file, bytes)
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            screen.present(picker, animated: true)
        }
    }

    private func finishSaving() -> (call: CAPPluginCall, file: URL, bytes: Data)? {
        let done = saving
        saving = nil
        if let folder = done?.file.deletingLastPathComponent() { try? FileManager.default.removeItem(at: folder) }
        return done
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishSaving()?.call.resolve(["saved": false])
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let done = finishSaving() else { return }
        guard let url = urls.first else { return done.call.resolve(["saved": false]) }
        disk.async {
            let scoped = url.startAccessingSecurityScopedResource()
            defer { if scoped { url.stopAccessingSecurityScopedResource() } }
            // iOS made the copy itself. Some providers do not let Ember read it back.
            guard let written = try? Data(contentsOf: url) else { return done.call.resolve(["saved": true, "checked": false]) }
            if written == done.bytes {
                done.call.resolve(["saved": true, "checked": true])
            } else {
                done.call.reject("The saved file did not match. Try another place.")
            }
        }
    }

    // MARK: Safety copy of the encrypted ledger

    /// Private to Ember and left out of iCloud and computer backups.
    private func folder(_ name: String? = nil) throws -> URL {
        var base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("Ember", isDirectory: true)
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try base.setResourceValues(values)
        guard let name else { return base }
        let inner = base.appendingPathComponent(name, isDirectory: true)
        try FileManager.default.createDirectory(at: inner, withIntermediateDirectories: true)
        return inner
    }

    private func copyFile() throws -> URL { try folder().appendingPathComponent("ledger-copy.json") }

    private static func sha256(_ text: String) -> String {
        SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private struct Box: Codable {
        var format = 1
        let seq: Int
        let savedAt: Double
        let sha256: String
        let raw: String
    }

    /// Writes a new file and then swaps it in. A crash leaves the old one.
    private func store(_ raw: String, seq: Int, at url: URL) throws {
        let box = Box(seq: seq, savedAt: (Date().timeIntervalSince1970 * 1000).rounded(), sha256: Self.sha256(raw), raw: raw)
        try JSONEncoder().encode(box).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func load(_ url: URL) throws -> Box? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let box = try JSONDecoder().decode(Box.self, from: Data(contentsOf: url))
        return box.format == 1 && Self.sha256(box.raw) == box.sha256 ? box : nil
    }

    private func onDisk(_ call: CAPPluginCall, _ work: @escaping () throws -> [String: Any]) {
        disk.async {
            do {
                call.resolve(try work())
            } catch {
                call.reject((error as? Failure)?.message ?? "Private storage is unavailable.", nil, error)
            }
        }
    }

    @objc func writeCopy(_ call: CAPPluginCall) {
        onDisk(call) {
            guard let raw = call.getString("raw"), let seq = call.getInt("seq") else { throw Failure(message: "Missing ledger.") }
            // Refuse anything readable, whatever the web side believes.
            let record = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any]
            guard record?["emberVault"] != nil else { throw Failure(message: "Not encrypted.") }
            try self.store(raw, seq: seq, at: self.copyFile())
            return [:]
        }
    }

    @objc func readCopy(_ call: CAPPluginCall) {
        onDisk(call) {
            guard let box = try self.load(self.copyFile()) else { return [:] }
            return ["seq": box.seq, "savedAt": box.savedAt, "raw": box.raw]
        }
    }

    @objc func removeCopy(_ call: CAPPluginCall) {
        onDisk(call) {
            let url = try self.copyFile()
            if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
            return [:]
        }
    }

    @objc func archive(_ call: CAPPluginCall) {
        onDisk(call) {
            guard let raw = call.getString("raw") else { throw Failure(message: "Missing ledger.") }
            let name = "\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString).json"
            try self.store(raw, seq: 0, at: self.folder("archive").appendingPathComponent(name))
            return [:]
        }
    }

    @objc func readArchive(_ call: CAPPluginCall) {
        onDisk(call) {
            let files = try FileManager.default.contentsOfDirectory(at: self.folder("archive"), includingPropertiesForKeys: nil)
                .filter { $0.pathExtension == "json" }
                .sorted { $0.lastPathComponent > $1.lastPathComponent }
            for file in files {
                guard let box = try? self.load(file), box.raw.contains("\"emberVault\"") else { continue }
                return ["id": file.lastPathComponent, "time": box.savedAt, "raw": box.raw]
            }
            return [:]
        }
    }

    @objc func removeArchive(_ call: CAPPluginCall) {
        onDisk(call) {
            let id = call.getString("id") ?? ""
            guard id.range(of: "^[0-9A-Fa-f-]+\\.json$", options: .regularExpression) != nil else { throw Failure(message: "Unknown copy.") }
            try FileManager.default.removeItem(at: self.folder("archive").appendingPathComponent(id))
            return [:]
        }
    }

    // MARK: Face ID and Touch ID

    private let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "ember-biometric",
        kSecAttrAccount as String: "ledger"
    ]

    // Which lock the shortcut belongs to. Not secret, and readable without asking for a face.
    private func markFile() throws -> URL { try folder().appendingPathComponent("biometric.txt") }

    private func forget() {
        SecItemDelete(item as CFDictionary)
        if let mark = try? markFile() { try? FileManager.default.removeItem(at: mark) }
    }

    @objc func biometricStatus(_ call: CAPPluginCall) {
        onDisk(call) {
            let context = LAContext()
            let ready = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil)
            let name = context.biometryType == .faceID ? "Face ID" : context.biometryType == .touchID ? "Touch ID" : "biometrics"
            let mark = try? String(contentsOf: self.markFile(), encoding: .utf8)
            var out: [String: Any] = ["available": ready, "name": name, "label": "Unlock with \(name)", "enrolled": mark != nil]
            if let mark { out["identity"] = mark }
            return out
        }
    }

    @objc func biometricRemove(_ call: CAPPluginCall) {
        onDisk(call) {
            self.forget()
            return [:]
        }
    }

    @objc func biometricEnroll(_ call: CAPPluginCall) {
        guard let secret = Data(base64Encoded: call.getString("secret") ?? ""), secret.count == 32 else {
            return call.reject("Unlock Ember first.")
        }
        let identity = call.getString("identity") ?? ""
        let context = LAContext()
        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: call.getString("title") ?? "Turn on unlock") { ok, error in
            self.disk.async {
                guard ok else { return self.refuse(call, error) }
                self.forget()
                var problem: Unmanaged<CFError>?
                // biometryCurrentSet: adding a face or finger makes this unreadable.
                guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .biometryCurrentSet, &problem) else {
                    return call.reject("This phone could not set that up. Your passphrase still works.")
                }
                var add = self.item
                add[kSecValueData as String] = secret
                add[kSecAttrAccessControl as String] = access
                guard SecItemAdd(add as CFDictionary, nil) == errSecSuccess else {
                    return call.reject("This phone could not set that up. Your passphrase still works.")
                }
                do {
                    try identity.write(to: self.markFile(), atomically: true, encoding: .utf8)
                    call.resolve()
                } catch {
                    self.forget()
                    call.reject("This phone could not set that up. Your passphrase still works.")
                }
            }
        }
    }

    @objc func biometricUnlock(_ call: CAPPluginCall) {
        disk.async {
            let context = LAContext()
            context.localizedReason = call.getString("title") ?? "Unlock Ember"
            context.localizedFallbackTitle = ""
            var query = self.item
            query[kSecReturnData as String] = true
            query[kSecUseAuthenticationContext as String] = context
            var found: CFTypeRef?
            switch SecItemCopyMatching(query as CFDictionary, &found) {
            case errSecSuccess:
                guard let secret = found as? Data else { return call.reject("Use your passphrase.", "failed") }
                call.resolve(["secret": secret.base64EncodedString()])
            case errSecItemNotFound:
                self.forget()
                call.reject("Your face or fingerprints changed.", "changed")
            case errSecUserCanceled:
                call.reject("Cancelled.", "cancelled")
            default:
                call.reject("Use your passphrase.", "failed")
            }
        }
    }

    private func refuse(_ call: CAPPluginCall, _ error: Error?) {
        let code = (error as? LAError)?.code
        let left = code == .userCancel || code == .systemCancel || code == .appCancel || code == .userFallback
        call.reject(error?.localizedDescription ?? "Use your passphrase.", left ? "cancelled" : "failed")
    }
}

/// Registers Ember's plugin and covers the screen before iOS takes its app switcher picture.
class EmberViewController: CAPBridgeViewController {
    private var cover: UIView?

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(EmberPlugin())
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(hideScreen), name: UIApplication.willResignActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(showScreen), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func hideScreen() {
        guard cover == nil, let window = view.window else { return }
        let sheet = UIView(frame: window.bounds)
        sheet.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        sheet.backgroundColor = .systemBackground
        let mark = UIImageView(image: UIImage(named: "Splash"))
        mark.contentMode = .scaleAspectFill
        mark.frame = sheet.bounds
        mark.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        sheet.addSubview(mark)
        window.addSubview(sheet)
        cover = sheet
    }

    @objc private func showScreen() {
        cover?.removeFromSuperview()
        cover = nil
    }
}
