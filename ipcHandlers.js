"use strict";
// ipcHandlers.ts
Object.defineProperty(exports, "__esModule", { value: true });
exports.initializeIpcHandlers = initializeIpcHandlers;
const electron_1 = require("electron");
const { store } = require("./store");

function initializeIpcHandlers({ getMainWindow, setWindowDimensions, resizeWindowToContent, getScreenshotQueue, getExtraScreenshotQueue, getImagePreview, processingHelper, PROCESSING_EVENTS, takeScreenshot, getView, toggleMainWindow, clearQueues, setView, moveWindowLeft, moveWindowRight, moveWindowUp, moveWindowDown, }) {
    console.log("Initializing IPC handlers");
    // Platform handler
    electron_1.ipcMain.handle("get-platform", () => {
        console.log("get-platform handler called, returning:", process.platform);
        return process.platform;
    });
    // Quit app handler
    electron_1.ipcMain.handle("quit-app", () => {
        console.log("Quit app requested from renderer");
        electron_1.app.quit();
    });
    // Window dimension handler
    electron_1.ipcMain.handle("update-content-dimensions", async (_event, { width, height }) => {
        if (width && height) {
            setWindowDimensions(width, height);
        }
    });
    
    // Dynamic window resize handler
    electron_1.ipcMain.handle("resize-window", async (_event, width, height) => {
        console.log("Resize window requested:", { width, height });
        try {
            if (resizeWindowToContent && width && height) {
                resizeWindowToContent(width, height);
                return { success: true };
            }
            return { success: false, error: "Invalid dimensions or handler not available" };
        } catch (error) {
            console.error("Error resizing window:", error);
            return { 
                success: false, 
                error: error instanceof Error ? error.message : "Failed to resize window" 
            };
        }
    });
    // Screenshot management handlers
    electron_1.ipcMain.handle("get-screenshots", async () => {
        try {
            let previews = [];
            const currentView = getView();
            console.log("get-screenshots called - current view:", currentView);
            if (currentView === "queue") {
                const queue = getScreenshotQueue();
                console.log("Getting main queue screenshots, count:", queue.length);
                previews = await Promise.all(queue.map(async (path) => ({
                    path,
                    preview: await getImagePreview(path),
                })));
            }
            else {
                const extraQueue = getExtraScreenshotQueue();
                console.log("Getting extra queue screenshots, count:", extraQueue.length);
                previews = await Promise.all(extraQueue.map(async (path) => ({
                    path,
                    preview: await getImagePreview(path),
                })));
            }
            console.log("Returning screenshots, count:", previews.length);
            return {
                success: true,
                previews: previews || [],
            };
        }
        catch (error) {
            console.error("Error getting screenshots:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Unknown error",
                previews: [],
            };
        }
    });

    // New handlers for stealth overlay
    electron_1.ipcMain.handle("take-screenshot", async () => {
        try {
            const screenshotPath = await takeScreenshot();
            const preview = await getImagePreview(screenshotPath);
            
            // Send the screenshot-taken event to update the UI
            const mainWindow = getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send("screenshot-taken", {
                    path: screenshotPath,
                    preview: preview
                });
            }
            
            return {
                success: true,
                path: screenshotPath,
                preview: preview
            };
        }
        catch (error) {
            console.error("Error taking screenshot:", error);
            
            // Send screenshot error event
            const mainWindow = getMainWindow();
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send(PROCESSING_EVENTS.SCREENSHOT_ERROR, 
                    error instanceof Error ? error.message : "Failed to take screenshot");
            }
            
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to take screenshot"
            };
        }
    });

    electron_1.ipcMain.handle("process-screenshots", async () => {
        try {
            await processingHelper?.processScreenshots();
            return { success: true };
        }
        catch (error) {
            console.error("Error processing screenshots:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to process screenshots"
            };
        }
    });

    electron_1.ipcMain.handle("get-screenshot-queue", async () => {
        try {
            const queue = getScreenshotQueue();
            const previews = await Promise.all(queue.map(async (path) => ({
                path,
                preview: await getImagePreview(path),
            })));
            return {
                success: true,
                screenshots: previews
            };
        }
        catch (error) {
            console.error("Error getting screenshot queue:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to get screenshot queue",
                screenshots: []
            };
        }
    });

    electron_1.ipcMain.handle("reset-view", () => {
        try {
            clearQueues();
            return { success: true };
        }
        catch (error) {
            console.error("Error resetting view:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to reset view"
            };
        }
    });

    electron_1.ipcMain.handle("toggle-window", () => {
        try {
            toggleMainWindow();
            return { success: true };
        }
        catch (error) {
            console.error("Error toggling window:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to toggle window"
            };
        }
    });
    // Add click-through handler
    electron_1.ipcMain.handle("set-ignore-mouse-events", (_event, ignore, options) => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
            win.setIgnoreMouseEvents(ignore, options);
        }
    });
    // Language selection handler - save to store and notify renderer
    electron_1.ipcMain.on("set-language", (_event, language) => {
        console.log("Setting language to:", language);
        
        // Save language to persistent store
        store.set("selectedLanguage", language);
        console.log("Language saved to store:", language);
        
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
            win.webContents.executeJavaScript(`
                if (typeof window.__LANGUAGE__ !== 'undefined') {
                    window.__LANGUAGE__ = '${language}';
                }
                // Also trigger the language change through the React state management
                if (window.setLanguage) {
                    window.setLanguage('${language}');
                }
                // Dispatch a custom event for language change
                window.dispatchEvent(new CustomEvent('language-changed', { 
                    detail: { language: '${language}' } 
                }));
            `);
        }
    });

    // Get saved language handler
    electron_1.ipcMain.handle("get-saved-language", () => {
        const language = store.get("selectedLanguage", "python");
        console.log("Retrieved saved language from store:", language);
        return language;
    });

    // Save language handler
    electron_1.ipcMain.handle("save-language", (_event, language) => {
        store.set("selectedLanguage", language);
        console.log("Language saved via IPC:", language);
        return { success: true };
    });

    // Clipboard handler
    electron_1.ipcMain.handle("copy-to-clipboard", async (_event, text) => {
        try {
            console.log("Copying text to clipboard:", text.substring(0, 50) + "...");
            electron_1.clipboard.writeText(text);
            return { success: true };
        }
        catch (error) {
            console.error("Error copying to clipboard:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to copy to clipboard"
            };
        }
    });

    // Window opacity handlers
    electron_1.ipcMain.handle("set-window-opacity", async (_event, opacity) => {
        try {
            const win = getMainWindow();
            if (win && !win.isDestroyed()) {
                // Clamp opacity between 0.1 and 1.0
                const clampedOpacity = Math.max(0.1, Math.min(1.0, opacity));
                win.setOpacity(clampedOpacity);
                // Save to store for persistence
                store.set("windowOpacity", clampedOpacity);
                console.log("Window opacity set to:", clampedOpacity);
                return { success: true, opacity: clampedOpacity };
            }
            return { success: false, error: "Window not available" };
        }
        catch (error) {
            console.error("Error setting window opacity:", error);
            return {
                success: false,
                error: error instanceof Error ? error.message : "Failed to set window opacity"
            };
        }
    });

    electron_1.ipcMain.handle("get-window-opacity", async () => {
        try {
            const opacity = store.get("windowOpacity", 1.0);
            return { success: true, opacity };
        }
        catch (error) {
            console.error("Error getting window opacity:", error);
            return { success: false, opacity: 1.0 };
        }
    });

    // Desktop sources handler for system audio
    electron_1.ipcMain.handle("get-desktop-sources", async () => {
        try {
            const sources = await electron_1.desktopCapturer.getSources({ types: ['screen'] });
            // Return simplified objects to avoid serialization issues
            return sources.map(source => ({
                id: source.id,
                name: source.name
            }));
        } catch (error) {
            console.error("Error getting desktop sources:", error);
            return [];
        }
    });

    // Open System Preferences handler
    electron_1.ipcMain.handle("open-system-preferences", async (_event, type) => {
        try {
            if (process.platform === 'darwin') {
                let url = 'x-apple.systempreferences:com.apple.preference.security';
                
                if (type === 'microphone') {
                    url += '?Privacy_Microphone';
                } else if (type === 'screen') {
                    url += '?Privacy_ScreenCapture';
                }
                
                await electron_1.shell.openExternal(url);
                return { success: true };
            }
            return { success: false, error: "Not supported on this platform" };
        } catch (error) {
            console.error("Error opening system preferences:", error);
            return { success: false, error: error instanceof Error ? error.message : "Failed to open settings" };
        }
    });

    // Process text handler
    electron_1.ipcMain.handle("process-text", async (_event, text) => {
        console.log("Process text requested");
        try {
            if (processingHelper) {
                // We don't await this because it sends events back
                processingHelper.processText(text);
                return { success: true };
            }
            return { success: false, error: "Processing helper not available" };
        } catch (error) {
            console.error("Error processing text:", error);
            return { success: false, error: error instanceof Error ? error.message : "Failed to process text" };
        }
    });
}
