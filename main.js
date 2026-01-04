"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.state = void 0;
exports.clearQueues = clearQueues;
exports.createWindow = createWindow;
exports.getExtraScreenshotQueue = getExtraScreenshotQueue;
exports.getHasDebugged = getHasDebugged;
exports.getImagePreview = getImagePreview;
exports.getMainWindow = getMainWindow;
exports.getProblemInfo = getProblemInfo;
exports.getScreenshotHelper = getScreenshotHelper;
exports.getScreenshotQueue = getScreenshotQueue;
exports.getView = getView;
exports.hideMainWindow = hideMainWindow;
exports.moveWindowHorizontal = moveWindowHorizontal;
exports.moveWindowVertical = moveWindowVertical;
exports.resizeWindowToContent = resizeWindowToContent;
exports.setHasDebugged = setHasDebugged;
exports.setProblemInfo = setProblemInfo;
exports.setView = setView;
exports.showMainWindow = showMainWindow;
exports.takeScreenshot = takeScreenshot;
exports.toggleMainWindow = toggleMainWindow;
exports.toggleStealthMode = toggleStealthMode;
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const ipcHandlers_1 = require("./ipcHandlers");
const url_1 = require("./url");
const ProcessingHelper_1 = require("./ProcessingHelper");
const ScreenshotHelper_1 = require("./ScreenshotHelper");
const shortcuts_1 = require("./shortcuts");
const { store } = require("./store");
// Set the app name that appears in task manager
electron_1.app.setName("Synapse");
// Constants
const isDev = !electron_1.app.isPackaged;
// Application State
const state = {
    // Window management properties
    mainWindow: null,
    isWindowVisible: false,
    isStealthMode: false, // STEALTH MODE: completely hides app from screen
    windowPosition: null,
    windowSize: null,
    screenWidth: 0,
    screenHeight: 0,
    step: 0,
    currentX: 0,
    currentY: 0,
    // Application helpers
    screenshotHelper: null,
    shortcutsHelper: null,
    processingHelper: null,
    // View and state management
    view: "queue",
    problemInfo: null,
    hasDebugged: false,
    // Processing events
    PROCESSING_EVENTS: {
        UNAUTHORIZED: "processing-unauthorized",
        NO_SCREENSHOTS: "processing-no-screenshots",
        API_KEY_INVALID: "processing-api-key-invalid",
        SCREENSHOT_ERROR: "screenshot-error",
        INITIAL_START: "initial-start",
        PROBLEM_EXTRACTED: "problem-extracted",
        SOLUTION_SUCCESS: "solution-success",
        INITIAL_SOLUTION_ERROR: "solution-error",
        DEBUG_START: "debug-start",
        DEBUG_SUCCESS: "debug-success",
        DEBUG_ERROR: "debug-error",
    },
};
exports.state = state;
// Initialize helpers
function initializeHelpers() {
    state.screenshotHelper = new ScreenshotHelper_1.ScreenshotHelper(state.view);
    state.processingHelper = new ProcessingHelper_1.ProcessingHelper({
        getScreenshotHelper,
        getMainWindow,
        getView,
        setView,
        getProblemInfo,
        setProblemInfo,
        getScreenshotQueue,
        getExtraScreenshotQueue,
        clearQueues,
        takeScreenshot,
        getImagePreview,
        setHasDebugged,
        getHasDebugged,
        PROCESSING_EVENTS: state.PROCESSING_EVENTS,
    });
    state.shortcutsHelper = new shortcuts_1.ShortcutsHelper({
        getMainWindow,
        takeScreenshot,
        getImagePreview,
        processingHelper: state.processingHelper,
        clearQueues,
        setView,
        isVisible: () => state.isWindowVisible,
        toggleMainWindow,
        toggleStealthMode, // STEALTH MODE toggle
        moveWindowLeft: () => moveWindowHorizontal((x) => x - state.step),
        moveWindowRight: () => moveWindowHorizontal((x) => x + state.step),
        moveWindowUp: () => moveWindowVertical((y) => y - state.step),
        moveWindowDown: () => moveWindowVertical((y) => y + state.step),
        resetWindowPosition,
        PROCESSING_EVENTS: state.PROCESSING_EVENTS,
        getScreenshotHelper,
    });
}
// Window management functions
async function createWindow() {
    if (state.mainWindow) {
        if (state.mainWindow.isMinimized())
            state.mainWindow.restore();
        return;
    }
    const primaryDisplay = electron_1.screen.getPrimaryDisplay();
    const workArea = primaryDisplay.workAreaSize;
    const displayBounds = primaryDisplay.bounds;
    state.screenWidth = displayBounds.width;
    state.screenHeight = displayBounds.height;
    state.step = 60;
    state.currentY = 0;
    const windowSettings = {
        width: 700,
        height: 50, 
        minWidth: 400,
        minHeight: 50,
        maxWidth: displayBounds.width,
        x: Math.floor((displayBounds.width - 700) / 2),
        y: 100, 
        icon: path_1.default.join(__dirname, "synapse-logo.png"),
        alwaysOnTop: true,
        visibleOnAllWorkspaces: true,
        fullscreenWindowTitle: false,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: isDev
                ? path_1.default.join(__dirname, "preload.js")
                : path_1.default.join(__dirname, "preload.js"),
            scrollBounce: true,
        },
        show: true,
        frame: false,
        transparent: true,
        fullscreenable: false,
        hasShadow: false, // Disable shadow to reduce visibility footprint
        backgroundColor: "#00000000", // Fully transparent for glass effect
        vibrancy: null, // DISABLE vibrancy - it makes windows visible to capture
        visualEffectState: "inactive",
        opacity: 1.0,
        skipTaskbar: true, // Hide from taskbar for stealth
        type: "panel", // Panel type for overlay
        paintWhenInitiallyHidden: true,
        titleBarStyle: "hidden",
        enableLargerThanScreen: true,
        movable: true,
        resizable: true,
        simpleFullscreen: true,
        roundedCorners: false,
        thickFrame: false,
        // CRITICAL: These settings help with screen capture exclusion
        focusable: true,
        acceptFirstMouse: true,
    };
    state.mainWindow = new electron_1.BrowserWindow(windowSettings);
    // Add more detailed logging for window events
    state.mainWindow.webContents.on("did-finish-load", () => {
        console.log("Window finished loading");
    });
    state.mainWindow.webContents.on("did-fail-load", async (event, errorCode, errorDescription) => {
        console.error("Window failed to load:", errorCode, errorDescription);
        // Log error but don't retry since we're using local files
    });
    if (isDev) {
        // In development, load the built files directly instead of dev server
        console.log("Loading built files in development mode:", path_1.default.join(__dirname, "index.html"));
        state.mainWindow.loadFile(path_1.default.join(__dirname, "index.html"));
    }
    else {
        // In production, load from the built files
        console.log("Loading production build:", path_1.default.join(__dirname, "index.html"));
        state.mainWindow.loadFile(path_1.default.join(__dirname, "index.html"));
    }
    // Configure window behavior
    state.mainWindow.webContents.setZoomFactor(1);
    
    // Allow mouse interaction
    state.mainWindow.setIgnoreMouseEvents(false);
    
    // if (isDev) {
    // state.mainWindow.webContents.openDevTools();
    // }
    // ============================================
    // MAXIMUM STEALTH MODE FOR ZOOM/SCREEN SHARING
    // ============================================
    
    // CRITICAL: Set content protection - this is the PRIMARY method
    state.mainWindow.setContentProtection(true);
    
    // CRITICAL: Set window sharing type to NONE - this excludes from screen capture
    // This is the KEY setting for Zoom desktop sharing invisibility
    if (state.mainWindow.setSharingType) {
        state.mainWindow.setSharingType('none');
    }
    
    // Use the native handle to set additional exclusion flags
    // This uses macOS CGWindowSharingType.none equivalent
    try {
        const { systemPreferences } = require('electron');
        // Exclude from window capture list
        state.mainWindow.excludedFromShownWindowsMenu = true;
    } catch (e) {
        console.log('Could not set additional exclusion flags');
    }
    
    // Apply content protection multiple times to ensure it sticks
    setTimeout(() => {
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.setContentProtection(true);
            if (state.mainWindow.setSharingType) {
                state.mainWindow.setSharingType('none');
            }
        }
    }, 100);
    setTimeout(() => {
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.setContentProtection(true);
            if (state.mainWindow.setSharingType) {
                state.mainWindow.setSharingType('none');
            }
        }
    }, 500);
    setTimeout(() => {
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.setContentProtection(true);
            if (state.mainWindow.setSharingType) {
                state.mainWindow.setSharingType('none');
            }
        }
    }, 1000);
    
    // CRITICAL: Make window visible on ALL spaces including fullscreen apps
    state.mainWindow.setVisibleOnAllWorkspaces(true, {
        visibleOnFullScreen: true,
        skipTransformProcessType: true
    });
    
    // Use "pop-up-menu" level - better balance of visibility and stealth
    state.mainWindow.setAlwaysOnTop(true, "pop-up-menu", 1);
    
    // Additional macOS-specific settings for fullscreen overlay AND stealth
    if (process.platform === "darwin") {
        // Re-apply ALL stealth settings periodically (every 500ms for aggressive protection)
        setInterval(() => {
            if (state.mainWindow && !state.mainWindow.isDestroyed() && state.isWindowVisible) {
                // Re-apply content protection (critical for Zoom invisibility)
                state.mainWindow.setContentProtection(true);
                // Re-apply sharing exclusion
                if (state.mainWindow.setSharingType) {
                    state.mainWindow.setSharingType('none');
                }
                state.mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
                state.mainWindow.setAlwaysOnTop(true, "pop-up-menu", 1);
                // Ensure hidden from Mission Control
                state.mainWindow.setHiddenInMissionControl(true);
            }
        }, 500);
    }
    
    // Additional screen capture resistance settings
    if (process.platform === "darwin") {
        // Ensure window is visible on macOS but hidden from screen capture
        state.mainWindow.setHiddenInMissionControl(true);
        state.mainWindow.setWindowButtonVisibility(false);
        // Ensure window is NOT in window switcher for stealth
        state.mainWindow.setSkipTaskbar(true);
        // Enable window shadow
        state.mainWindow.setHasShadow(true);
    }
    // Prevent the window from being captured by screen recording
    state.mainWindow.webContents.setBackgroundThrottling(false);
    state.mainWindow.webContents.setFrameRate(60);
    // Set up window listeners
    state.mainWindow.on("move", handleWindowMove);
    state.mainWindow.on("resize", handleWindowResize);
    state.mainWindow.on("closed", handleWindowClosed);
    // Initialize window state
    const bounds = state.mainWindow.getBounds();
    state.windowPosition = { x: bounds.x, y: bounds.y };
    state.windowSize = { width: bounds.width, height: bounds.height };
    state.currentX = bounds.x;
    state.currentY = bounds.y;
    state.isWindowVisible = true; // Start visible
    
    // Force show window
    state.mainWindow.show();
    state.mainWindow.focus();
    
    await (0, url_1.handleCustomProtocol)(state.mainWindow);
}
function handleWindowMove() {
    if (!state.mainWindow)
        return;
    const bounds = state.mainWindow.getBounds();
    state.windowPosition = { x: bounds.x, y: bounds.y };
    state.currentX = bounds.x;
    state.currentY = bounds.y;
}
function handleWindowResize() {
    if (!state.mainWindow)
        return;
    const bounds = state.mainWindow.getBounds();
    state.windowSize = { width: bounds.width, height: bounds.height };
}
function handleWindowClosed() {
    state.mainWindow = null;
    state.isWindowVisible = false;
    state.windowPosition = null;
    state.windowSize = null;
}
// Window visibility functions
function hideMainWindow() {
    if (!state.mainWindow?.isDestroyed()) {
        const bounds = state.mainWindow.getBounds();
        state.windowPosition = { x: bounds.x, y: bounds.y };
        state.windowSize = { width: bounds.width, height: bounds.height };
        state.mainWindow.setIgnoreMouseEvents(true, { forward: true });
        // Maintain stealth settings during hide
        state.mainWindow.setContentProtection(true);
        if (state.mainWindow.setSharingType) {
            state.mainWindow.setSharingType('none');
        }
        state.mainWindow.setAlwaysOnTop(true, "pop-up-menu", 1);
        state.mainWindow.setVisibleOnAllWorkspaces(true, {
            visibleOnFullScreen: true,
        });
        
        // Smooth fade out
        let opacity = 1.0;
        const timer = setInterval(() => {
            if (!state.mainWindow || state.mainWindow.isDestroyed()) {
                clearInterval(timer);
                return;
            }
            opacity -= 0.1;
            if (opacity <= 0) {
                clearInterval(timer);
                state.mainWindow.setOpacity(0);
                state.mainWindow.hide();
                state.isWindowVisible = false;
            } else {
                state.mainWindow.setOpacity(opacity);
            }
        }, 10);
    }
}

function showMainWindow() {
    // If window is null or destroyed, try to create a new one
    if (!state.mainWindow || state.mainWindow.isDestroyed()) {
        console.log("Window is null or destroyed, creating new window");
        createWindow().catch((err) => {
            console.error("Failed to create new window:", err);
        });
        return;
    }
    try {
        if (state.windowPosition && state.windowSize) {
            state.mainWindow.setBounds({
                ...state.windowPosition,
                ...state.windowSize,
            });
        }
        
        // Get saved opacity (default to 1.0 if not set)
        const savedOpacity = store.get("windowOpacity", 1.0);
        console.log("Restoring window with saved opacity:", savedOpacity);
        
        // Re-apply fullscreen overlay AND stealth settings
        state.mainWindow.setContentProtection(true);
        if (state.mainWindow.setSharingType) {
            state.mainWindow.setSharingType('none');
        }
        state.mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        state.mainWindow.setAlwaysOnTop(true, "pop-up-menu", 1);
        state.mainWindow.setHiddenInMissionControl(true);
        
        // Restore window state
        state.mainWindow.setIgnoreMouseEvents(false);
        state.mainWindow.setOpacity(0); // Start invisible
        state.mainWindow.show();
        state.mainWindow.focus();
        state.isWindowVisible = true;

        // Smooth fade in to saved opacity
        let opacity = 0;
        const timer = setInterval(() => {
            if (!state.mainWindow || state.mainWindow.isDestroyed()) {
                clearInterval(timer);
                return;
            }
            opacity += 0.1;
            if (opacity >= savedOpacity) {
                clearInterval(timer);
                state.mainWindow.setOpacity(savedOpacity);
                // Re-apply stealth after fade completes
                state.mainWindow.setContentProtection(true);
                if (state.mainWindow.setSharingType) {
                    state.mainWindow.setSharingType('none');
                }
                state.mainWindow.setAlwaysOnTop(true, "pop-up-menu", 1);
            } else {
                state.mainWindow.setOpacity(opacity);
            }
        }, 10);

    }
    catch (error) {
        console.error("Error showing window:", error);
        // If we encounter an error, try to create a new window
        createWindow().catch((err) => {
            console.error("Failed to create new window after error:", err);
        });
    }
}
function toggleMainWindow() {
    if (state.isWindowVisible) {
        hideMainWindow();
    }
    else {
        showMainWindow();
    }
}

// ============================================
// STEALTH MODE - Instantly hide/show for screen sharing
// ============================================
function toggleStealthMode() {
    if (!state.mainWindow || state.mainWindow.isDestroyed()) {
        console.log("Stealth Mode: No window to toggle");
        return;
    }
    
    state.isStealthMode = !state.isStealthMode;
    
    if (state.isStealthMode) {
        // ENTERING STEALTH MODE - Instantly hide everything
        console.log("🔒 STEALTH MODE: ON - Window hidden from screen");
        
        // Save current position before hiding
        if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            const bounds = state.mainWindow.getBounds();
            state.windowPosition = { x: bounds.x, y: bounds.y };
            state.windowSize = { width: bounds.width, height: bounds.height };
        }
        
        // Instantly hide - no animation for speed
        state.mainWindow.setOpacity(0);
        state.mainWindow.hide();
        
        // Notify user via system notification (optional)
        const { Notification } = require('electron');
        if (Notification.isSupported()) {
            new Notification({
                title: 'Synapse Stealth Mode',
                body: 'App hidden. Press Cmd+Shift+H to show.',
                silent: true
            }).show();
        }
    } else {
        // EXITING STEALTH MODE - Instantly show
        console.log("🔓 STEALTH MODE: OFF - Window visible");
        
        // Restore position
        if (state.windowPosition && state.windowSize) {
            state.mainWindow.setBounds({
                ...state.windowPosition,
                ...state.windowSize,
            });
        }
        
        // Re-apply all settings
        state.mainWindow.setContentProtection(true);
        if (state.mainWindow.setSharingType) {
            state.mainWindow.setSharingType('none');
        }
        state.mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        state.mainWindow.setAlwaysOnTop(true, "pop-up-menu", 1);
        state.mainWindow.setHiddenInMissionControl(true);
        
        // Get saved opacity
        const savedOpacity = store.get("windowOpacity", 1.0);
        
        // Instantly show
        state.mainWindow.setOpacity(savedOpacity);
        state.mainWindow.show();
        state.mainWindow.focus();
        state.isWindowVisible = true;
        
        // Notify user
        const { Notification } = require('electron');
        if (Notification.isSupported()) {
            new Notification({
                title: 'Synapse Stealth Mode',
                body: 'App visible again.',
                silent: true
            }).show();
        }
    }
}

// Window movement functions
function moveWindowHorizontal(updateFn) {
    if (!state.mainWindow)
        return;
    const newX = updateFn(state.currentX);
    // Allow much more flexible movement - window can move almost entirely off screen
    // This allows content from the right edge to be brought to the left when content is wide
    const windowWidth = state.windowSize?.width || 0;
    const maxLeftLimit = -(windowWidth - 100); // Allow window to move left until only 100px is visible at right
    const maxRightLimit = state.screenWidth - 100; // Allow window to move right until only 100px is visible at left
    

    
    // Only update if within bounds
    if (newX >= maxLeftLimit && newX <= maxRightLimit) {
        state.currentX = newX;
        state.mainWindow.setPosition(Math.round(state.currentX), Math.round(state.currentY));
    }
}
function moveWindowVertical(updateFn) {
    if (!state.mainWindow)
        return;
    const newY = updateFn(state.currentY);
    // Allow much more flexible movement - window can move almost entirely off screen
    // This allows bottom content to be brought to the top when content is large
    const windowHeight = state.windowSize?.height || 0;
    const maxUpLimit = -(windowHeight - 100); // Allow window to move up until only 100px is visible at bottom
    const maxDownLimit = state.screenHeight - 100; // Allow window to move down until only 100px is visible at top
    

    // Only update if within bounds
    if (newY >= maxUpLimit && newY <= maxDownLimit) {
        state.currentY = newY;
        state.mainWindow.setPosition(Math.round(state.currentX), Math.round(state.currentY));
    }
}
// Reset window position and size to initial state
function resetWindowPosition() {
    if (!state.mainWindow)
        return;
    
    // Default dimensions
    const defaultWidth = 700;
    const defaultHeight = 50;
    
    // Get display bounds for centering
    const primaryDisplay = electron_1.screen.getPrimaryDisplay();
    const displayBounds = primaryDisplay.bounds;
    
    // Calculate centered position
    const centerX = Math.floor((displayBounds.width - defaultWidth) / 2);
    const defaultY = 100;
    
    // Reset state
    state.currentX = centerX;
    state.currentY = defaultY;
    
    // Reset window bounds to default size and position
    state.mainWindow.setBounds({
        x: centerX,
        y: defaultY,
        width: defaultWidth,
        height: defaultHeight
    });
    
    // Also update stored window size
    state.windowSize = { width: defaultWidth, height: defaultHeight };
    state.windowPosition = { x: centerX, y: defaultY };
    
    console.log("Window reset to default:", { x: centerX, y: defaultY, width: defaultWidth, height: defaultHeight });
}
// Window dimension functions
function setWindowDimensions(width, height) {
    if (!state.mainWindow?.isDestroyed()) {
        const [currentX, currentY] = state.mainWindow.getPosition();
        const primaryDisplay = electron_1.screen.getPrimaryDisplay();
        const workArea = primaryDisplay.workAreaSize;
        const maxWidth = Math.floor(workArea.width);
        state.mainWindow.setBounds({
            x: Math.min(currentX, workArea.width - width),
            y: currentY,
            width: Math.min(width, maxWidth),
            height: Math.ceil(height),
        });
    }
}

// Dynamic window resizing based on content
function resizeWindowToContent(requestedWidth, requestedHeight) {
    if (!state.mainWindow || state.mainWindow.isDestroyed()) {
        console.log('Window not available for resizing');
        return;
    }
    
    try {
        const primaryDisplay = electron_1.screen.getPrimaryDisplay();
        const displayBounds = primaryDisplay.bounds;
        
        // Get current bounds to preserve position
        const currentBounds = state.mainWindow.getBounds();
        
        // Use requested dimensions or fallback to current/display bounds
        // If no width requested, keep current width to avoid snapping to full screen
        let newWidth = requestedWidth || currentBounds.width;
        let newHeight = requestedHeight || currentBounds.height;
        
        // Cap width at display width
        newWidth = Math.min(newWidth, displayBounds.width);
        
        // CRITICAL: Cap height at display height minus some padding (e.g. 100px)
        // This ensures the window doesn't go off-screen, forcing internal scrollbars to appear
        const maxAllowedHeight = displayBounds.height - 100;
        newHeight = Math.min(newHeight, maxAllowedHeight);

        console.log('Resizing window to:', { 
            requestedWidth, 
            requestedHeight, 
            newWidth, 
            newHeight,
            currentX: currentBounds.x,
            currentY: currentBounds.y
        });
        
        // Calculate new X position to keep window on screen (anchored right if it was on the right)
        let newX = currentBounds.x;
        
        // If the window is positioned towards the right side, keep it anchored to the right when expanding
        if (currentBounds.x + currentBounds.width >= displayBounds.width - 50) {
             newX = displayBounds.width - newWidth;
        }
        
        // Set new bounds
        state.mainWindow.setBounds({
            x: newX,
            y: currentBounds.y,
            width: newWidth,
            height: newHeight,
        });
        
        // Update state
        state.windowSize = { width: newWidth, height: newHeight };
        state.windowPosition = { x: newX, y: currentBounds.y };
        
    } catch (error) {
        console.error('Error resizing window:', error);
    }
}

// Initialize application
async function initializeApp() {
    try {
        initializeHelpers();
        (0, ipcHandlers_1.initializeIpcHandlers)({
            getMainWindow,
            setWindowDimensions,
            resizeWindowToContent,
            getScreenshotQueue,
            getExtraScreenshotQueue,
            getImagePreview,
            processingHelper: state.processingHelper,
            PROCESSING_EVENTS: state.PROCESSING_EVENTS,
            takeScreenshot,
            getView,
            toggleMainWindow,
            clearQueues,
            setView,
            moveWindowLeft: () => moveWindowHorizontal((x) => x - state.step),
            moveWindowRight: () => moveWindowHorizontal((x) => x + state.step),
            moveWindowUp: () => moveWindowVertical((y) => y - state.step),
            moveWindowDown: () => moveWindowVertical((y) => y + state.step),
        });
        await createWindow();
        state.shortcutsHelper?.registerGlobalShortcuts();
    }
    catch (error) {
        console.error("Failed to initialize application:", error);
        electron_1.app.quit();
    }
}
// Prevent multiple instances of the app
if (!electron_1.app.requestSingleInstanceLock()) {
    electron_1.app.quit();
}
else {
    electron_1.app.on("window-all-closed", () => {
        if (process.platform !== "darwin") {
            electron_1.app.quit();
            state.mainWindow = null;
        }
    });
}
electron_1.app.on("activate", () => {
    if (electron_1.BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    }
});
// State getter/setter functions
function getMainWindow() {
    return state.mainWindow;
}
function getView() {
    return state.view;
}
function setView(view) {
    console.log("setView called - changing from", state.view, "to", view);
    state.view = view;
    state.screenshotHelper?.setView(view);
    console.log("setView completed - current view is now:", state.view);
}
function getScreenshotHelper() {
    return state.screenshotHelper;
}
function getProblemInfo() {
    return state.problemInfo;
}
function setProblemInfo(problemInfo) {
    state.problemInfo = problemInfo;
}
function getScreenshotQueue() {
    return state.screenshotHelper?.getScreenshotQueue() || [];
}
function getExtraScreenshotQueue() {
    return state.screenshotHelper?.getExtraScreenshotQueue() || [];
}
function clearQueues() {
    console.log("clearQueues called - current view:", state.view);
    state.screenshotHelper?.clearQueues();
    state.problemInfo = null;
    setView("queue");
    console.log("clearQueues completed");
}
async function takeScreenshot() {
    if (!state.mainWindow)
        throw new Error("No main window available");
    return state.screenshotHelper?.takeScreenshot() || "";
}
async function getImagePreview(filepath) {
    return state.screenshotHelper?.getImagePreview(filepath) || "";
}
function setHasDebugged(value) {
    state.hasDebugged = value;
}
function getHasDebugged() {
    return state.hasDebugged;
}
electron_1.app.whenReady().then(initializeApp);
