"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ShortcutsHelper = void 0;
const electron_1 = require("electron");
class ShortcutsHelper {
    constructor(deps) {
        this.deps = deps;
    }
    registerGlobalShortcuts() {
        electron_1.globalShortcut.register("CommandOrControl+H", async () => {
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow) {
                console.log("Taking screenshot...");
                try {
                    // Get current view from ScreenshotHelper
                    const currentView = this.deps.getScreenshotHelper()?.getView();
                    console.log("Current view when taking screenshot:", currentView);
                    const screenshotPath = await this.deps.takeScreenshot();
                    const preview = await this.deps.getImagePreview(screenshotPath);
                    mainWindow.webContents.send("screenshot-taken", {
                        path: screenshotPath,
                        preview,
                    });
                }
                catch (error) {
                    console.error("Error capturing screenshot from shortcuts.ts:", error);
                    if (mainWindow && !mainWindow.isDestroyed()) {
                        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.SCREENSHOT_ERROR, error instanceof Error ? error.message : "Failed to capture screenshot");
                    }
                }
            }
        });
        electron_1.globalShortcut.register("CommandOrControl+Enter", async () => {
            await this.deps.processingHelper?.processScreenshots();
        });
        electron_1.globalShortcut.register("CommandOrControl+G", () => {
            console.log("Cmd/Ctrl+G pressed - starting reset process");
            // Cancel ongoing API requests
            this.deps.processingHelper?.cancelOngoingRequests();
            // Clear both screenshot queues
            this.deps.clearQueues();
            console.log("Cleared queues.");
            // Reset window position
            this.deps.resetWindowPosition();
            // Notify renderer process to switch view to 'queue'
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                console.log("Sending reset-view event to renderer");
                mainWindow.webContents.send("reset-view");
            }
            console.log("Cmd/Ctrl+G reset process completed");
        });
        // New shortcuts for moving the window
        electron_1.globalShortcut.register("CommandOrControl+Left", () => {
            console.log("Cmd/Ctrl + Left pressed. Moving window left.");
            this.deps.moveWindowLeft();
        });
        electron_1.globalShortcut.register("CommandOrControl+Right", () => {
            console.log("Cmd/Ctrl + Right pressed. Moving window right.");
            this.deps.moveWindowRight();
        });
        electron_1.globalShortcut.register("CommandOrControl+Down", () => {
            console.log("Cmd/Ctrl + down pressed. Moving window down.");
            this.deps.moveWindowDown();
        });
        electron_1.globalShortcut.register("CommandOrControl+Up", () => {
            console.log("Cmd/Ctrl + Up pressed. Moving window Up.");
            this.deps.moveWindowUp();
        });
        electron_1.globalShortcut.register("CommandOrControl+B", () => {
            console.log("Cmd/Ctrl+B pressed - toggling window");
            this.deps.toggleMainWindow();
        });

        // STEALTH MODE - Instantly hide/show app for screen sharing
        electron_1.globalShortcut.register("CommandOrControl+Shift+H", () => {
            console.log("Cmd/Ctrl+Shift+H pressed - toggling STEALTH MODE");
            this.deps.toggleStealthMode();
        });

        // Language selection shortcuts
        electron_1.globalShortcut.register("CommandOrControl+Shift+P", () => {
            console.log("Ctrl+Shift+P pressed - selecting Python language");
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("set-language", "python");
            }
        });
        electron_1.globalShortcut.register("CommandOrControl+Shift+Z", () => {
            console.log("Ctrl+Shift+Z pressed - selecting C++ language");
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("set-language", "cpp");
            }
        });
        electron_1.globalShortcut.register("CommandOrControl+Shift+J", () => {
            console.log("Ctrl+Shift+J pressed - selecting Java language");
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("set-language", "java");
            }
        });
        electron_1.globalShortcut.register("CommandOrControl+Shift+S", () => {
            console.log("Ctrl+Shift+S pressed - selecting JavaScript language");
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("set-language", "javascript");
            }
        });
        electron_1.globalShortcut.register("CommandOrControl+Shift+R", () => {
            console.log("Ctrl+Shift+R pressed - selecting React language");
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("set-language", "react");
            }
        });

        // Copy code shortcut
        electron_1.globalShortcut.register("CommandOrControl+Shift+C", () => {
            console.log("Ctrl+Shift+C pressed - copying code to clipboard");
            const mainWindow = this.deps.getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("copy-code-request");
            }
        });

        // Unregister shortcuts when quitting
        electron_1.app.on("will-quit", () => {
            electron_1.globalShortcut.unregisterAll();
        });
    }
}
exports.ShortcutsHelper = ShortcutsHelper;
