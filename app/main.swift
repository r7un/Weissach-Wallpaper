// SPDX-License-Identifier: GPL-3.0-or-later
// Weissach for Mac: a menu bar app that puts the wallpaper on the desktop,
// above the system wallpaper and below your icons.

import AppKit
import IOKit.ps
import ServiceManagement
import WebKit

// MARK: - Settings

struct Theme { let id, name, english: String }

enum Setting {
    static let defaults: [String: Any] = [
        "theme": "spektrum", "appearance": "auto", "scene": 40, "quotes": "often",
        "credits": true, "motion": "full", "battery": false,
    ]
    static var store: UserDefaults { UserDefaults.standard }
    static func text(_ key: String) -> String { store.string(forKey: key) ?? "" }
}

// MARK: - One display

final class Screen: NSObject, WKNavigationDelegate {
    let window: NSWindow
    let web: WKWebView
    private let page: URL
    private(set) var ready = false
    var onReady: (() -> Void)?

    init(screen: NSScreen, page: URL, config: String) {
        self.page = page
        window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
        // One step below the desktop icons, so files stay visible and clickable.
        window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopIconWindow)) - 1)
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        window.ignoresMouseEvents = true
        window.isReleasedWhenClosed = false
        window.hasShadow = false
        window.backgroundColor = .black

        let setup = WKWebViewConfiguration()
        setup.userContentController.addUserScript(WKUserScript(
            source: "window.WEISSACH_HOST = 'mac'; window.WEISSACH_CONFIG = \(config);",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: NSRect(origin: .zero, size: screen.frame.size), configuration: setup)
        web.autoresizingMask = [.width, .height]
        super.init()

        web.navigationDelegate = self
        window.contentView = web
        window.setFrame(screen.frame, display: true)
        window.orderFrontRegardless()
        load()
    }

    private func load() {
        ready = false
        web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }

    func run(_ script: String) {
        guard ready else { return }
        web.evaluateJavaScript(script, completionHandler: nil)
    }

    func close() {
        web.navigationDelegate = nil
        window.orderOut(nil)
        window.close()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        onReady?()
    }

    // macOS may reclaim the web process while the Mac sleeps. Start again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
}

// MARK: - App

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var item: NSStatusItem!
    private var screens: [Screen] = []
    private var themes: [Theme] = []
    private var pausedByUser = false
    private var asleep = false
    private var timer: Timer?

    private var webFolder: URL {
        Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        Setting.store.register(defaults: Setting.defaults)
        themes = readThemes()

        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.image = icon()
        item.button?.setAccessibilityLabel("Weissach")
        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu

        build()

        let centre = NotificationCenter.default
        centre.addObserver(self, selector: #selector(displaysChanged),
                           name: NSApplication.didChangeScreenParametersNotification, object: nil)
        centre.addObserver(self, selector: #selector(refresh),
                           name: NSWindow.didChangeOcclusionStateNotification, object: nil)
        centre.addObserver(self, selector: #selector(powerChanged),
                           name: Notification.Name.NSProcessInfoPowerStateDidChange, object: nil)
        let work = NSWorkspace.shared.notificationCenter
        work.addObserver(self, selector: #selector(slept), name: NSWorkspace.screensDidSleepNotification, object: nil)
        work.addObserver(self, selector: #selector(woke), name: NSWorkspace.screensDidWakeNotification, object: nil)
        work.addObserver(self, selector: #selector(push),
                         name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        // Low Power Mode is announced; switching between mains and battery is not.
        timer = Timer.scheduledTimer(timeInterval: 30, target: self, selector: #selector(refresh), userInfo: nil, repeats: true)
        timer?.tolerance = 10
    }

    // The theme list lives in web/themes.js, so new themes appear here by themselves.
    private func readThemes() -> [Theme] {
        guard let source = try? String(contentsOf: webFolder.appendingPathComponent("themes.js"), encoding: .utf8),
              let start = source.range(of: "= ["), let end = source.range(of: "];", options: .backwards),
              let data = ("[" + source[start.upperBound..<end.lowerBound] + "]").data(using: .utf8),
              let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]]
        else { return [] }
        return list.compactMap { entry in
            guard let id = entry["id"] as? String, let name = entry["name"] as? String else { return nil }
            return Theme(id: id, name: name, english: entry["english"] as? String ?? "")
        }
    }

    // MARK: Displays

    private func build() {
        screens.forEach { $0.close() }
        let page = webFolder.appendingPathComponent("index.html")
        screens = NSScreen.screens.enumerated().map { index, display in
            let screen = Screen(screen: display, page: page, config: config(offset: index))
            screen.onReady = { [weak self] in self?.refresh() }
            return screen
        }
    }

    private func config(offset: Int?) -> String {
        let store = Setting.store
        let calm = Setting.text("motion") == "still" || NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        var values: [String: Any] = [
            "theme": Setting.text("theme"), "appearance": Setting.text("appearance"),
            "scene": max(15, store.integer(forKey: "scene")), "quotes": Setting.text("quotes"),
            "credits": store.bool(forKey: "credits"), "motion": calm ? "still" : "full",
        ]
        if let offset = offset { values["offset"] = offset }
        guard let data = try? JSONSerialization.data(withJSONObject: values),
              let json = String(data: data, encoding: .utf8) else { return "{}" }
        return json
    }

    @objc private func push() {
        let json = config(offset: nil)
        screens.forEach { $0.run("Weissach.configure(\(json))") }
    }

    /// Animate only what someone can see.
    @objc private func refresh() {
        let saving = ProcessInfo.processInfo.isLowPowerModeEnabled
            || (Setting.store.bool(forKey: "battery") && onBattery())
        for screen in screens {
            let hidden = !screen.window.occlusionState.contains(.visible)
            screen.run("Weissach.pause(\(pausedByUser || asleep || saving || hidden))")
        }
    }

    // This one can arrive on a background thread.
    @objc private func powerChanged() {
        DispatchQueue.main.async { [weak self] in self?.refresh() }
    }

    private func onBattery() -> Bool {
        guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let source = IOPSGetProvidingPowerSourceType(info)?.takeUnretainedValue() else { return false }
        return (source as String) == "Battery Power"
    }

    @objc private func displaysChanged() {
        // Several of these arrive together when a display is plugged in.
        NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(rebuild), object: nil)
        perform(#selector(rebuild), with: nil, afterDelay: 1)
    }
    @objc private func rebuild() { build() }
    @objc private func slept() { asleep = true; refresh() }
    @objc private func woke() { asleep = false; refresh() }

    // MARK: Menu

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        let store = Setting.store

        add(menu, "Next Scene", #selector(nextScene), key: "n")
        add(menu, "Show a Quote", #selector(showQuote), key: "k")
        add(menu, pausedByUser ? "Resume" : "Pause", #selector(togglePause), key: "p")
        menu.addItem(.separator())

        let colours: [(String, Any)] = [("Spektrum (all colours)", "spektrum"), ("Zufall (surprise me)", "zufall")]
            + themes.map { ("\($0.name) (\($0.english))", $0.id as Any) }
        choices(menu, "Colour", "theme", colours, dividerAfter: 2)
        choices(menu, "Appearance", "appearance", [("Match System", "auto"), ("Light", "light"), ("Dark", "dark")])
        choices(menu, "Change Scene", "scene", [("Every 20 Seconds", 20), ("Every 40 Seconds", 40),
                                                 ("Every 2 Minutes", 120), ("Every 10 Minutes", 600)])
        choices(menu, "Senna Quotes", "quotes", [("Every Scene", "often"), ("Every Third Scene", "sometimes"), ("Never", "never")])
        choices(menu, "Motion", "motion", [("Full", "full"), ("Still", "still")])
        menu.addItem(.separator())

        add(menu, "Show Photo Credits", #selector(toggleCredits)).state = store.bool(forKey: "credits") ? .on : .off
        add(menu, "Pause on Battery", #selector(toggleBattery)).state = store.bool(forKey: "battery") ? .on : .off
        add(menu, "Open at Login", #selector(toggleLogin)).state = SMAppService.mainApp.status == .enabled ? .on : .off
        add(menu, "Use Matching Still as System Wallpaper", #selector(setStill))
        menu.addItem(.separator())
        add(menu, "About Weissach", #selector(about))
        add(menu, "Quit Weissach", #selector(quit), key: "q")
    }

    @discardableResult
    private func add(_ menu: NSMenu, _ title: String, _ action: Selector, key: String = "") -> NSMenuItem {
        let entry = NSMenuItem(title: title, action: action, keyEquivalent: key)
        entry.target = self
        menu.addItem(entry)
        return entry
    }

    private func choices(_ menu: NSMenu, _ title: String, _ key: String, _ options: [(String, Any)], dividerAfter: Int = -1) {
        let parent = NSMenuItem(title: title, action: nil, keyEquivalent: ""), sub = NSMenu(title: title)
        let current = Setting.store.object(forKey: key).map { "\($0)" }
        for (index, option) in options.enumerated() {
            if index == dividerAfter { sub.addItem(.separator()) }
            let entry = add(sub, option.0, #selector(choose(_:)))
            entry.representedObject = [key, option.1] as [Any]
            entry.state = "\(option.1)" == current ? .on : .off
        }
        parent.submenu = sub
        menu.addItem(parent)
    }

    @objc private func choose(_ sender: NSMenuItem) {
        guard let pair = sender.representedObject as? [Any], pair.count == 2, let key = pair[0] as? String else { return }
        Setting.store.set(pair[1], forKey: key)
        push()
    }

    @objc private func nextScene() { screens.forEach { $0.run("Weissach.next()") } }
    @objc private func showQuote() { screens.first?.run("Weissach.quote()") }
    @objc private func togglePause() { pausedByUser.toggle(); refresh() }

    private func toggle(_ key: String) { Setting.store.set(!Setting.store.bool(forKey: key), forKey: key) }
    @objc private func toggleCredits() { toggle("credits"); push() }
    @objc private func toggleBattery() { toggle("battery"); refresh() }

    @objc private func toggleLogin() {
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            else { try SMAppService.mainApp.register() }
        } catch { report("Could not change the login item.", error.localizedDescription) }
    }

    /// The lock screen and Mission Control show the system wallpaper, so offer one that matches.
    @objc private func setStill() {
        let dark = Setting.text("appearance") == "dark" || (Setting.text("appearance") == "auto"
            && NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua)
        let chosen = Setting.text("theme")
        let name = themes.contains { $0.id == chosen } ? chosen : "schiefer"
        let file = "\(name)-\(dark ? "dark" : "light").png"
        do {
            // Copied out of the app, so the wallpaper survives if the app is moved or deleted.
            let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                                     appropriateFor: nil, create: true).appendingPathComponent("Weissach")
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let target = folder.appendingPathComponent(file)
            if !FileManager.default.fileExists(atPath: target.path) {
                try FileManager.default.copyItem(
                    at: Bundle.main.resourceURL!.appendingPathComponent("stills").appendingPathComponent(file), to: target)
            }
            for display in NSScreen.screens {
                try NSWorkspace.shared.setDesktopImageURL(target, for: display, options: [:])
            }
        } catch { report("Could not set the wallpaper.", error.localizedDescription) }
    }

    @objc private func about() {
        NSApp.activate(ignoringOtherApps: true)
        NSApp.orderFrontStandardAboutPanel(options: [
            .credits: NSAttributedString(
                string: "Dedicated to the engineers of Weissach.\n\nAn independent fan project. Not affiliated with or endorsed by Porsche, the Senna family or Senna Brands.\n\nPhotographs from Unsplash; see CREDITS.md.",
                attributes: [.font: NSFont.systemFont(ofSize: 11), .foregroundColor: NSColor.labelColor]),
        ])
    }

    @objc private func quit() { NSApp.terminate(nil) }

    private func report(_ title: String, _ detail: String) {
        NSApp.activate(ignoringOtherApps: true)
        let alert = NSAlert()
        alert.messageText = title
        alert.informativeText = detail
        alert.runModal()
    }

    /// A pixel coupe, drawn as a template so it follows the menu bar colour.
    private func icon() -> NSImage {
        let rows = ["......######......", "....##..#..##.....", "...#....#....##...", ".################.",
                    "##################", "###..########..###", "##.##.######.##.##", "...##........##..."]
        let image = NSImage(size: NSSize(width: 18, height: 18), flipped: true) { _ in
            NSColor.black.setFill()
            for (y, row) in rows.enumerated() {
                for (x, mark) in row.enumerated() where mark == "#" {
                    NSRect(x: x, y: y + 5, width: 1, height: 1).fill()
                }
            }
            return true
        }
        image.isTemplate = true
        return image
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
