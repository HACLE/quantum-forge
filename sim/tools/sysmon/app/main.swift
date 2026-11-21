// Mac Monitor — jendela kecil mengambang (always on top) untuk beban Mac mini.
// Menyalakan server sysmon.mjs sendiri kalau belum jalan, lalu menampilkan /?mini.
import Cocoa
import WebKit

let sysmonDir = "/Users/chandra/AI/Quantum Forge/sim/tools/sysmon"
let url = URL(string: "http://127.0.0.1:8795/?mini")!

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var panel: NSPanel!
    var web: WKWebView!
    var server: Process?

    func applicationDidFinishLaunching(_ n: Notification) {
        startServerIfNeeded()

        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 320, height: 212),
                        styleMask: [.titled, .closable, .resizable, .utilityWindow, .nonactivatingPanel],
                        backing: .buffered, defer: false)
        panel.title = "Mac mini"
        panel.level = .floating
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.hidesOnDeactivate = false
        panel.isFloatingPanel = true
        panel.appearance = NSAppearance(named: .darkAqua)
        panel.backgroundColor = NSColor(red: 0.043, green: 0.051, blue: 0.063, alpha: 1)
        panel.contentAspectRatio = NSSize(width: 320, height: 212)
        panel.minSize = NSSize(width: 220, height: 170)

        web = WKWebView(frame: panel.contentView!.bounds)
        web.autoresizingMask = [.width, .height]
        web.setValue(false, forKey: "drawsBackground")
        web.navigationDelegate = self
        panel.contentView!.addSubview(web)

        if !panel.setFrameUsingName("MacMonitorPanel") {
            if let s = NSScreen.main?.visibleFrame {
                panel.setFrameOrigin(NSPoint(x: s.maxX - 340, y: s.maxY - 250))
            }
        }
        panel.setFrameAutosaveName("MacMonitorPanel")
        panel.orderFrontRegardless()
        load()
        // Watchdog: tiap 10 detik cek server; kalau mati, nyalakan lagi lalu muat ulang
        Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { _ in
            var req = URLRequest(url: URL(string: "http://127.0.0.1:8795/api/stats")!); req.timeoutInterval = 4
            URLSession.shared.dataTask(with: req) { _, resp, _ in
                if (resp as? HTTPURLResponse)?.statusCode != 200 {
                    DispatchQueue.main.async { self.startServerIfNeeded(); self.load() }
                }
            }.resume()
        }
    }

    func load() { web.load(URLRequest(url: url)) }

    // Server belum siap → coba lagi
    func webView(_ w: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError _: Error) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.load() }
    }

    func startServerIfNeeded() {
        let p = Process()
        let node = ["/opt/homebrew/bin/node", "/usr/local/bin/node"].first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/opt/homebrew/bin/node"
        p.executableURL = URL(fileURLWithPath: node)
        p.arguments = [sysmonDir + "/sysmon.mjs"]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        try? p.run()   // kalau port sudah dipakai, proses ini langsung keluar sendiri
        server = p
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { if server?.isRunning == true { server?.terminate() } }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
let menu = NSMenu(); let item = NSMenuItem(); menu.addItem(item)
let sub = NSMenu(); sub.addItem(withTitle: "Keluar Mac Monitor", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
item.submenu = sub; app.mainMenu = menu
app.run()
