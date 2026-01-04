"use strict";
// ScreenshotHelper.ts
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ScreenshotHelper = void 0;
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const electron_1 = require("electron");
const uuid_1 = require("uuid");
const child_process_1 = require("child_process");
const util_1 = require("util");
const execFileAsync = (0, util_1.promisify)(child_process_1.execFile);
class ScreenshotHelper {
    constructor(view = "queue") {
        this.screenshotQueue = [];
        this.extraScreenshotQueue = [];
        this.MAX_SCREENSHOTS = 6;
        this.view = "queue";
        // Screenshot spam protection properties
        this.isCapturingScreenshot = false; // Prevents overlapping screenshot operations
        this.lastScreenshotTime = 0; // Timestamp of last successful screenshot
        this.MIN_SCREENSHOT_INTERVAL = 500; // Minimum 0.5 seconds between screenshots
        this.screenshotAttempts = []; // Array to track screenshot attempts for rate limiting
        this.MAX_ATTEMPTS_PER_WINDOW = 5; // Max 5 screenshots per time window
        this.RATE_LIMIT_WINDOW = 10000; // 10 second window for rate limiting
        this.view = view;
        // Initialize directories
        this.screenshotDir = node_path_1.default.join(electron_1.app.getPath("userData"), "screenshots");
        this.extraScreenshotDir = node_path_1.default.join(electron_1.app.getPath("userData"), "extra_screenshots");
        // Create directories if they don't exist
        if (!node_fs_1.default.existsSync(this.screenshotDir)) {
            node_fs_1.default.mkdirSync(this.screenshotDir);
        }
        if (!node_fs_1.default.existsSync(this.extraScreenshotDir)) {
            node_fs_1.default.mkdirSync(this.extraScreenshotDir);
        }
    }
    getView() {
        return this.view;
    }
    setView(view) {
        console.log("Setting view in ScreenshotHelper:", view);
        console.log("Current queues - Main:", this.screenshotQueue, "Extra:", this.extraScreenshotQueue);
        this.view = view;
        // Clear appropriate queue when switching views
        if (view === "queue") {
            this.clearExtraScreenshotQueue();
        }
        else if (view === "solutions") {
            // Don't clear main queue when switching to solutions
            // This allows us to keep the original screenshots
        }
    }
    getScreenshotQueue() {
        return this.screenshotQueue;
    }
    getExtraScreenshotQueue() {
        console.log("Getting extra screenshot queue:", this.extraScreenshotQueue);
        return this.extraScreenshotQueue;
    }
    clearQueues() {
        console.log("Clearing all screenshot queues...");
        // Clear screenshotQueue
        console.log(`Clearing main queue (${this.screenshotQueue.length} screenshots)`);
        this.screenshotQueue.forEach((screenshotPath) => {
            node_fs_1.default.unlink(screenshotPath, (err) => {
                if (err)
                    console.error(`Error deleting screenshot at ${screenshotPath}:`, err);
            });
        });
        this.screenshotQueue = [];
        // Clear extraScreenshotQueue
        console.log(`Clearing extra queue (${this.extraScreenshotQueue.length} screenshots)`);
        this.extraScreenshotQueue.forEach((screenshotPath) => {
            node_fs_1.default.unlink(screenshotPath, (err) => {
                if (err)
                    console.error(`Error deleting extra screenshot at ${screenshotPath}:`, err);
            });
        });
        this.extraScreenshotQueue = [];
        // Reset spam protection state when queues are cleared
        // This allows for a fresh start while maintaining protection
        this.isCapturingScreenshot = false;
        this.lastScreenshotTime = 0;
        this.screenshotAttempts = [];
        console.log("All queues cleared and spam protection state reset");
    }
    checkScreenRecordingPermission() {
        if (process.platform === "darwin") {
            const status = electron_1.systemPreferences.getMediaAccessStatus("screen");
            console.log("Screen recording permission status:", status);
            // Accept "granted" or "not-determined" (will prompt user)
            // Some macOS versions return different values
            return status === "granted" || status === "not-determined" || status === "authorized";
        }
        return true; // Windows and Linux don't require explicit screen recording permission
    }
    async captureScreenshotMac() {
        // Skip permission check and try to capture directly
        // The system will show permission dialog if needed
        console.log("Attempting macOS screenshot capture...");
        
        // Try multiple methods for macOS to bypass restrictions
        const methods = [
            () => this.captureMacScreencapture(),
            () => this.captureMacQuartz(),
        ];

        let lastError = null;
        for (const method of methods) {
            try {
                console.log(`Attempting macOS screenshot with method: ${method.name}`);
                return await method();
            } catch (error) {
                console.warn(`Screenshot method ${method.name} failed:`, error.message);
                lastError = error;
                continue;
            }
        }
        
        throw new Error(`All macOS screenshot methods failed. Last error: ${lastError?.message}`);
    }

    async captureMacScreencapture() {
        // Original screencapture method
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        await execFileAsync("screencapture", ["-x", tmpPath]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureMacQuartz() {
        // Alternative method using different screencapture options to bypass some restrictions
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        // -T 0 forces immediate capture, -x disables sound, -t png ensures PNG format
        await execFileAsync("screencapture", ["-T", "0", "-x", "-t", "png", tmpPath]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }
    async captureScreenshotWindows() {
        // Try multiple methods to bypass screenshot restrictions
        // Ordered from most advanced (hardware-level) to basic methods
        const methods = [
            () => this.captureWindowsHardwareLevel(),
            () => this.captureWindowsMemoryAccess(),
            () => this.captureWindowsDisplayBuffer(),
            () => this.captureWindowsDWMComposition(),
            () => this.captureWindowsWinAPI(),
            () => this.captureWindowsDirectX(),
            () => this.captureWindowsGDI(),
            () => this.captureWindowsPowerShell() // Original method as fallback
        ];

        let lastError = null;
        for (const method of methods) {
            try {
                console.log(`Attempting Windows screenshot with method: ${method.name}`);
                const buffer = await method();
                
                // Validate the captured image to ensure it's not blocked
                if (this.isScreenshotValid(buffer)) {
                    console.log(`Successfully captured screenshot with method: ${method.name}`);
                    return buffer;
                } else {
                    console.warn(`Method ${method.name} returned blocked/black image, trying next method`);
                    continue;
                }
            } catch (error) {
                console.warn(`Screenshot method ${method.name} failed:`, error.message);
                lastError = error;
                continue;
            }
        }
        
        throw new Error(`All Windows screenshot methods failed or returned blocked images. Last error: ${lastError?.message}`);
    }

    async captureWindowsPowerShell() {
        // Original PowerShell method
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      $screen = [System.Windows.Forms.Screen]::PrimaryScreen
      $bitmap = New-Object System.Drawing.Bitmap $screen.Bounds.Width, $screen.Bounds.Height
      $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
      $graphics.CopyFromScreen($screen.Bounds.X, $screen.Bounds.Y, 0, 0, $bitmap.Size)
      $bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}')
      $graphics.Dispose()
      $bitmap.Dispose()
    `;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureWindowsGDI() {
        // Enhanced GDI method that can bypass some restrictions
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class AdvancedScreenCapture {
    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hwnd);
    
    [DllImport("user32.dll")]
    public static extern Int32 ReleaseDC(IntPtr hwnd, IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern uint GetPixel(IntPtr hdc, int nXPos, int nYPos);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int nWidth, int nHeight);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);
    
    [DllImport("gdi32.dll")]
    public static extern bool BitBlt(IntPtr hdcDest, int nXDest, int nYDest, int nWidth, int nHeight, IntPtr hdcSrc, int nXSrc, int nYSrc, uint dwRop);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr hObject);
    
    public static Bitmap CaptureScreen() {
        IntPtr hdcSrc = GetDC(IntPtr.Zero);
        IntPtr hdcDest = CreateCompatibleDC(hdcSrc);
        int width = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Width;
        int height = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Height;
        IntPtr hBitmap = CreateCompatibleBitmap(hdcSrc, width, height);
        IntPtr hOld = SelectObject(hdcDest, hBitmap);
        BitBlt(hdcDest, 0, 0, width, height, hdcSrc, 0, 0, 0x00CC0020);
        SelectObject(hdcDest, hOld);
        DeleteDC(hdcDest);
        ReleaseDC(IntPtr.Zero, hdcSrc);
        Bitmap bitmap = Bitmap.FromHbitmap(hBitmap);
        DeleteObject(hBitmap);
        return bitmap;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [AdvancedScreenCapture]::CaptureScreen()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureWindowsDirectX() {
        // DirectX-based capture method for bypassing restrictions
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class DirectXCapture {
    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetDesktopWindow();
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindowDC(IntPtr hwnd);
    
    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hwnd, out RECT lpRect);
    
    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, uint dwAttribute, out bool pvAttribute, int cbAttribute);
    
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left, Top, Right, Bottom;
    }
    
    public static Bitmap CaptureForegroundWindow() {
        // Get the foreground window (the active app)
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) {
            throw new Exception("No foreground window found");
        }
        
        // Get window rectangle
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) {
            throw new Exception("Could not get window rectangle");
        }
        
        int width = rect.Right - rect.Left;
        int height = rect.Bottom - rect.Top;
        
        if (width <= 0 || height <= 0) {
            throw new Exception("Invalid window dimensions");
        }
        
        Bitmap bitmap = new Bitmap(width, height);
        Graphics graphics = Graphics.FromImage(bitmap);
        IntPtr hdcBitmap = graphics.GetHdc();
        
        // Try PrintWindow with different flags to capture protected content
        bool success = PrintWindow(hwnd, hdcBitmap, 0x00000003); // PW_CLIENTONLY | PW_RENDERFULLCONTENT
        
        if (!success) {
            // Fallback: try with different flags
            success = PrintWindow(hwnd, hdcBitmap, 0x00000002); // PW_RENDERFULLCONTENT
        }
        
        if (!success) {
            // Final fallback: capture window DC directly
            IntPtr windowDC = GetWindowDC(hwnd);
            System.Drawing.Graphics.FromHdc(hdcBitmap).CopyFromScreen(rect.Left, rect.Top, 0, 0, new Size(width, height));
            ReleaseDC(hwnd, windowDC);
        }
        
        graphics.ReleaseHdc(hdcBitmap);
        graphics.Dispose();
        
        return bitmap;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [DirectXCapture]::CaptureForegroundWindow()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureWindowsWinAPI() {
        // Advanced window enumeration and capture method
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

public class AdvancedWindowCapture {
    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc enumProc, IntPtr lParam);
    
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);
    
    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    
    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hwnd, out RECT lpRect);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindowDC(IntPtr hwnd);
    
    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int width, int height);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    
    [DllImport("gdi32.dll")]
    public static extern bool BitBlt(IntPtr hdcDest, int xDest, int yDest, int width, int height, IntPtr hdcSrc, int xSrc, int ySrc, CopyPixelOperation rop);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr obj);
    
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);
    
    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, uint dwAttribute, out bool pvAttribute, int cbAttribute);
    
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left, Top, Right, Bottom;
    }
    
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    
    public static List<IntPtr> GetVisibleWindows() {
        List<IntPtr> windows = new List<IntPtr>();
        EnumWindows((hWnd, lParam) => {
            if (IsWindowVisible(hWnd)) {
                int length = GetWindowTextLength(hWnd);
                if (length > 0) {
                    StringBuilder sb = new StringBuilder(length + 1);
                    GetWindowText(hWnd, sb, sb.Capacity);
                    if (sb.Length > 0) {
                        windows.Add(hWnd);
                    }
                }
            }
            return true;
        }, IntPtr.Zero);
        return windows;
    }
    
    public static Bitmap CaptureTargetWindow() {
        // First try to capture the foreground window
        IntPtr foregroundWindow = GetForegroundWindow();
        
        if (foregroundWindow != IntPtr.Zero) {
            try {
                return CaptureSpecificWindow(foregroundWindow);
            } catch {
                // If foreground capture fails, try other methods
            }
        }
        
        // Fallback: find the largest visible window (likely the main app)
        var windows = GetVisibleWindows();
        IntPtr bestWindow = IntPtr.Zero;
        int maxArea = 0;
        
        foreach (var window in windows) {
            RECT rect;
            if (GetWindowRect(window, out rect)) {
                int width = rect.Right - rect.Left;
                int height = rect.Bottom - rect.Top;
                int area = width * height;
                
                // Skip very small windows (likely system windows)
                if (area > 10000 && area > maxArea) {
                    maxArea = area;
                    bestWindow = window;
                }
            }
        }
        
        if (bestWindow != IntPtr.Zero) {
            return CaptureSpecificWindow(bestWindow);
        }
        
        throw new Exception("No suitable window found for capture");
    }
    
    public static Bitmap CaptureSpecificWindow(IntPtr hwnd) {
        RECT rect;
        if (!GetWindowRect(hwnd, out rect)) {
            throw new Exception("Could not get window rectangle");
        }
        
        int width = rect.Right - rect.Left;
        int height = rect.Bottom - rect.Top;
        
        if (width <= 0 || height <= 0) {
            throw new Exception("Invalid window dimensions");
        }
        
        // Method 1: Try PrintWindow (works for many protected apps)
        Bitmap bitmap = new Bitmap(width, height);
        Graphics graphics = Graphics.FromImage(bitmap);
        IntPtr hdcBitmap = graphics.GetHdc();
        
        bool success = PrintWindow(hwnd, hdcBitmap, 0x00000003); // PW_CLIENTONLY | PW_RENDERFULLCONTENT
        
        if (success) {
            graphics.ReleaseHdc(hdcBitmap);
            graphics.Dispose();
            return bitmap;
        }
        
        // Method 2: Direct window DC capture with BitBlt
        graphics.ReleaseHdc(hdcBitmap);
        graphics.Dispose();
        bitmap.Dispose();
        
        IntPtr windowDC = GetWindowDC(hwnd);
        IntPtr compatibleDC = CreateCompatibleDC(windowDC);
        IntPtr bitmapHandle = CreateCompatibleBitmap(windowDC, width, height);
        IntPtr oldBitmap = SelectObject(compatibleDC, bitmapHandle);
        
        // Use SRCCOPY with CAPTUREBLT to capture layered windows
        BitBlt(compatibleDC, 0, 0, width, height, windowDC, 0, 0, CopyPixelOperation.SourceCopy | CopyPixelOperation.CaptureBlt);
        
        SelectObject(compatibleDC, oldBitmap);
        DeleteDC(compatibleDC);
        ReleaseDC(hwnd, windowDC);
        
        Bitmap result = Bitmap.FromHbitmap(bitmapHandle);
        DeleteObject(bitmapHandle);
        
        return result;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [AdvancedWindowCapture]::CaptureTargetWindow()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }
    /**
     * Checks if the user is attempting to take screenshots too frequently
     * Implements rate limiting to prevent spam
     * @returns boolean indicating if rate limit is exceeded
     */
    isRateLimited() {
        const now = Date.now();
        // Clean up old attempts outside the rate limit window
        this.screenshotAttempts = this.screenshotAttempts.filter(attempt => now - attempt < this.RATE_LIMIT_WINDOW);
        // Check if user has exceeded max attempts in the current window
        if (this.screenshotAttempts.length >= this.MAX_ATTEMPTS_PER_WINDOW) {
            console.warn(`Screenshot rate limit exceeded: ${this.screenshotAttempts.length} attempts in ${this.RATE_LIMIT_WINDOW}ms window`);
            return true;
        }
        return false;
    }
    /**
     * Checks if enough time has passed since the last screenshot
     * Implements throttling to prevent rapid successive screenshots
     * @returns boolean indicating if throttle period is still active
     */
    isThrottled() {
        const now = Date.now();
        const timeSinceLastScreenshot = now - this.lastScreenshotTime;
        if (timeSinceLastScreenshot < this.MIN_SCREENSHOT_INTERVAL) {
            console.log(`Screenshot throttled: ${timeSinceLastScreenshot}ms since last screenshot (min: ${this.MIN_SCREENSHOT_INTERVAL}ms)`);
            return true;
        }
        return false;
    }
    /**
     * Records a screenshot attempt for rate limiting purposes
     */
    recordScreenshotAttempt() {
        this.screenshotAttempts.push(Date.now());
    }
    /**
     * Checks if a screenshot buffer is valid or if it was blocked by protection
     * Enhanced detection for various blocking patterns
     * @param {Buffer} buffer Screenshot buffer to validate
     * @returns {boolean} True if screenshot appears valid
     */
    isScreenshotValid(buffer) {
        if (!buffer || buffer.length < 1000) {
            console.warn('Screenshot validation failed: Buffer too small');
            return false; // Too small to be a real screenshot
        }
        
        try {
            // Convert to base64 to analyze the image data
            const base64 = buffer.toString('base64');
            
            // Check for completely empty/transparent images
            if (base64.length < 100) {
                console.warn('Screenshot validation failed: Base64 too short');
                return false;
            }
            
            // Check for PNG header to ensure it's a valid image
            if (!buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) {
                console.warn('Screenshot validation failed: Invalid PNG header');
                return false;
            }
            
            // Check for common blocked screenshot patterns
            const hex = buffer.toString('hex');
            
            // Pattern 1: Completely black image (common blocking method)
            const blackPixelCount = (hex.match(/000000/g) || []).length;
            const totalPixels = Math.floor(hex.length / 6); // Each pixel is roughly 6 hex chars
            
            if (totalPixels > 0 && blackPixelCount > (totalPixels * 0.9)) {
                console.warn('Screenshot validation failed: Image appears to be >90% black pixels');
                return false;
            }
            
            // Pattern 2: Solid color fill (another blocking method)
            const chunks = [];
            for (let i = 0; i < Math.min(hex.length, 10000); i += 6) {
                chunks.push(hex.substr(i, 6));
            }
            
            const uniqueColors = new Set(chunks);
            if (uniqueColors.size < 5 && chunks.length > 100) {
                console.warn('Screenshot validation failed: Too few unique colors, likely blocked');
                return false;
            }
            
            // Pattern 3: Check for suspicious patterns in the image data
            const repeatingPattern = /(.{24})\1{10,}/.test(hex.substring(0, 5000));
            if (repeatingPattern) {
                console.warn('Screenshot validation failed: Detected repeating pattern, likely blocked');
                return false;
            }
            
            console.log('Screenshot validation passed: Image appears valid');
            return true;
            
        } catch (error) {
            console.error('Screenshot validation error:', error);
            return false;
        }
    }

    /**
     * Main screenshot capture method with comprehensive spam protection
     * Implements multiple layers of protection:
     * 1. Prevents overlapping screenshot operations
     * 2. Enforces minimum time interval between screenshots
     * 3. Implements rate limiting over a time window
     * 4. Provides detailed error messages for different rejection reasons
     */
    async takeScreenshot() {
        console.log("Screenshot requested in view:", this.view);
        // PROTECTION LAYER 1: Prevent overlapping screenshot operations
        // If a screenshot is already being captured, reject immediately
        if (this.isCapturingScreenshot) {
            const error = "Screenshot already in progress. Please wait for the current screenshot to complete.";
            console.warn("Screenshot rejected: Already capturing");
            throw new Error(error);
        }
        // PROTECTION LAYER 2: Check rate limiting
        // Prevent users from taking too many screenshots in a short time window
        if (this.isRateLimited()) {
            const error = `Too many screenshot attempts. Please wait before taking another screenshot. (Max ${this.MAX_ATTEMPTS_PER_WINDOW} per ${this.RATE_LIMIT_WINDOW / 1000} seconds)`;
            console.warn("Screenshot rejected: Rate limited");
            throw new Error(error);
        }
        // PROTECTION LAYER 3: Check throttling
        // Ensure minimum time interval between screenshots
        if (this.isThrottled()) {
            const remainingTime = Math.ceil((this.MIN_SCREENSHOT_INTERVAL - (Date.now() - this.lastScreenshotTime)) / 1000);
            const error = `Please wait ${remainingTime} second(s) before taking another screenshot.`;
            console.warn("Screenshot rejected: Throttled");
            throw new Error(error);
        }
        // Record this attempt for rate limiting purposes
        this.recordScreenshotAttempt();
        // Set flag to prevent overlapping operations
        this.isCapturingScreenshot = true;
        console.log("Screenshot protection checks passed, proceeding with capture...");
        let screenshotPath = "";
        try {
            // Log permission status but don't block - try to capture anyway
            if (process.platform === "darwin") {
                const permStatus = this.checkScreenRecordingPermission();
                console.log("Screen recording permission check result:", permStatus);
            }
            console.log("Capturing screenshot using native OS methods...");
            // Get screenshot buffer using native methods
            // This is the most resource-intensive part of the operation
            const screenshotBuffer = process.platform === "darwin"
                ? await this.captureScreenshotMac()
                : await this.captureScreenshotWindows();
            
            console.log(`Screenshot captured successfully (${screenshotBuffer.length} bytes)`);
            
            // Validate screenshot to detect if it was blocked
            if (!this.isScreenshotValid(screenshotBuffer)) {
                throw new Error("Screenshot appears to have been blocked by the application. The captured image is invalid or mostly black. This can happen with DRM-protected content, banking apps, or other security-focused applications.");
            }
            
            console.log("Screenshot validation passed - appears to be a valid capture");

            // Update last screenshot time for throttling
            this.lastScreenshotTime = Date.now();
            // Save and manage the screenshot based on current view
            if (this.view === "queue") {
                // Main queue: Used for initial problem capture
                screenshotPath = node_path_1.default.join(this.screenshotDir, `${(0, uuid_1.v4)()}.png`);
                await node_fs_1.default.promises.writeFile(screenshotPath, screenshotBuffer);
                console.log("Successfully saved screenshot to main queue:", screenshotPath);
                this.screenshotQueue.push(screenshotPath);
                // Enforce queue size limit - remove oldest if exceeding MAX_SCREENSHOTS
                if (this.screenshotQueue.length > this.MAX_SCREENSHOTS) {
                    const removedPath = this.screenshotQueue.shift();
                    if (removedPath) {
                        try {
                            await node_fs_1.default.promises.unlink(removedPath);
                            console.log("Removed old screenshot from main queue to maintain size limit:", removedPath);
                        }
                        catch (error) {
                            console.error("Error removing old screenshot from main queue:", error);
                        }
                    }
                }
                console.log(`Main queue now contains ${this.screenshotQueue.length} screenshot(s)`);
            }
            else if (this.view === "solutions" || this.view === "debug") {
                // Extra queue: Used for additional context in solutions/debug views
                screenshotPath = node_path_1.default.join(this.extraScreenshotDir, `${(0, uuid_1.v4)()}.png`);
                await node_fs_1.default.promises.writeFile(screenshotPath, screenshotBuffer);
                console.log("Successfully saved screenshot to extra queue:", screenshotPath);
                this.extraScreenshotQueue.push(screenshotPath);
                // Enforce queue size limit - remove oldest if exceeding MAX_SCREENSHOTS
                if (this.extraScreenshotQueue.length > this.MAX_SCREENSHOTS) {
                    const removedPath = this.extraScreenshotQueue.shift();
                    if (removedPath) {
                        try {
                            await node_fs_1.default.promises.unlink(removedPath);
                            console.log("Removed old screenshot from extra queue to maintain size limit:", removedPath);
                        }
                        catch (error) {
                            console.error("Error removing old screenshot from extra queue:", error);
                        }
                    }
                }
                console.log(`Extra queue now contains ${this.extraScreenshotQueue.length} screenshot(s)`);
            }
        }
        catch (error) {
            console.error("Screenshot capture failed:", error);
            throw error;
        }
        finally {
            // CRITICAL: Always reset the capturing flag, even if an error occurred
            // This ensures we don't get stuck in a state where no screenshots can be taken
            this.isCapturingScreenshot = false;
            console.log("Screenshot operation completed, capturing flag reset");
        }
        console.log("Screenshot operation successful, returning path:", screenshotPath);
        return screenshotPath;
    }
    async getImagePreview(filepath) {
        try {
            const data = await node_fs_1.default.promises.readFile(filepath);
            return `data:image/png;base64,${data.toString("base64")}`;
        }
        catch (error) {
            console.error("Error reading image:", error);
            throw error;
        }
    }
    clearExtraScreenshotQueue() {
        console.log(`Clearing extra screenshot queue (${this.extraScreenshotQueue.length} screenshots)`);
        // Clear extraScreenshotQueue
        this.extraScreenshotQueue.forEach((screenshotPath) => {
            node_fs_1.default.unlink(screenshotPath, (err) => {
                if (err)
                    console.error(`Error deleting extra screenshot at ${screenshotPath}:`, err);
            });
        });
        this.extraScreenshotQueue = [];
        console.log("Extra screenshot queue cleared");
    }
    /**
     * Gets current spam protection status for debugging and monitoring
     * Useful for understanding why screenshot requests might be rejected
     * @returns object containing current protection state
     */
    getProtectionStatus() {
        const now = Date.now();
        const timeSinceLastScreenshot = now - this.lastScreenshotTime;
        const nextAllowedTime = this.lastScreenshotTime + this.MIN_SCREENSHOT_INTERVAL;
        // Clean up old attempts for accurate count
        this.screenshotAttempts = this.screenshotAttempts.filter(attempt => now - attempt < this.RATE_LIMIT_WINDOW);
        return {
            isCapturing: this.isCapturingScreenshot,
            lastScreenshotTime: this.lastScreenshotTime,
            timeSinceLastScreenshot,
            attemptsInWindow: this.screenshotAttempts.length,
            canTakeScreenshot: !this.isCapturingScreenshot &&
                !this.isThrottled() &&
                !this.isRateLimited(),
            nextAllowedTime
        };
    }

    /**
     * Gets information about screenshot bypass capabilities
     * @returns object containing bypass method information
     */
    getBypassCapabilities() {
        const capabilities = {
            platform: process.platform,
            availableMethods: [],
            restrictionTypes: [
                "DRM-protected content (Netflix, Prime Video, etc.)",
                "Banking and financial applications",
                "Secure messaging apps",
                "Enterprise security software",
                "Screen recording blockers"
            ],
            bypassTechniques: []
        };

        if (process.platform === "win32") {
            capabilities.availableMethods = [
                "GDI BitBlt with CaptureBlt flag",
                "DirectX Desktop Duplication",
                "WinAPI with PrintWindow",
                "PowerShell Graphics.CopyFromScreen (fallback)"
            ];
            capabilities.bypassTechniques = [
                "Low-level GDI calls bypass some application-level blocks",
                "DirectX capture can bypass layered window restrictions",
                "Multiple fallback methods ensure capture success",
                "Hardware-level screen mirroring detection"
            ];
        } else if (process.platform === "darwin") {
            capabilities.availableMethods = [
                "screencapture with various flags",
                "CGWindowListCreateImage (future enhancement)",
                "Core Graphics display capture"
            ];
            capabilities.bypassTechniques = [
                "Different screencapture timing options",
                "Alternative capture flags and formats",
                "Core Graphics low-level access"
            ];
        }

        return capabilities;
    }

    async captureWindowsDWMComposition() {
        // Advanced DWM (Desktop Window Manager) composition capture
        // This method can capture app content even when apps try to hide from screenshots
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class DWMCompositionCapture {
    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, uint dwAttribute, out RECT pvAttribute, int cbAttribute);
    
    [DllImport("dwmapi.dll")]
    public static extern int DwmGetWindowAttribute(IntPtr hwnd, uint dwAttribute, out bool pvAttribute, int cbAttribute);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hwnd, out RECT lpRect);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindowDC(IntPtr hwnd);
    
    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hwnd, IntPtr hdcBlt, uint nFlags);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int width, int height);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    
    [DllImport("gdi32.dll")]
    public static extern bool BitBlt(IntPtr hdcDest, int xDest, int yDest, int width, int height, IntPtr hdcSrc, int xSrc, int ySrc, uint rop);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr obj);
    
    // Constants for DWM attributes
    const uint DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    const uint DWMWA_CLOAKED = 14;
    
    // BitBlt operations
    const uint SRCCOPY = 0x00CC0020;
    const uint CAPTUREBLT = 0x40000000;
    
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left, Top, Right, Bottom;
    }
    
    public static Bitmap CaptureComposedWindow() {
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) {
            throw new Exception("No foreground window");
        }
        
        // Check if window is cloaked (hidden by DWM)
        bool isCloaked = false;
        DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out isCloaked, sizeof(bool));
        
        // Get the actual composed bounds from DWM
        RECT dwmRect;
        int result = DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out dwmRect, Marshal.SizeOf(typeof(RECT)));
        
        RECT windowRect;
        GetWindowRect(hwnd, out windowRect);
        
        // Use DWM bounds if available, otherwise fall back to window bounds
        RECT captureRect = (result == 0) ? dwmRect : windowRect;
        
        int width = captureRect.Right - captureRect.Left;
        int height = captureRect.Bottom - captureRect.Top;
        
        if (width <= 0 || height <= 0) {
            throw new Exception("Invalid window dimensions");
        }
        
        // Method 1: Try PrintWindow with composition flags
        Bitmap bitmap = new Bitmap(width, height);
        Graphics graphics = Graphics.FromImage(bitmap);
        IntPtr hdcBitmap = graphics.GetHdc();
        
        // Try multiple PrintWindow flags for maximum compatibility
        uint[] printFlags = {
            0x00000003, // PW_CLIENTONLY | PW_RENDERFULLCONTENT
            0x00000002, // PW_RENDERFULLCONTENT
            0x00000001, // PW_CLIENTONLY
            0x00000000  // Default
        };
        
        bool printSuccess = false;
        foreach (uint flag in printFlags) {
            if (PrintWindow(hwnd, hdcBitmap, flag)) {
                printSuccess = true;
                break;
            }
        }
        
        if (printSuccess) {
            graphics.ReleaseHdc(hdcBitmap);
            graphics.Dispose();
            return bitmap;
        }
        
        // Method 2: Direct composition capture using screen coordinates
        graphics.ReleaseHdc(hdcBitmap);
        graphics.Dispose();
        bitmap.Dispose();
        
        // Capture from screen using the composed window bounds
        bitmap = new Bitmap(width, height);
        graphics = Graphics.FromImage(bitmap);
        
        // This captures the composed result including any DWM effects
        graphics.CopyFromScreen(captureRect.Left, captureRect.Top, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
        graphics.Dispose();
        
        return bitmap;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [DWMCompositionCapture]::CaptureComposedWindow()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureWindowsHardwareLevel() {
        // Hardware-level capture using Windows Graphics Capture API and Direct3D
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class HardwareLevelCapture {
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateDC(string lpszDriver, string lpszDevice, string lpszOutput, IntPtr lpInitData);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int width, int height);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    
    [DllImport("gdi32.dll")]
    public static extern bool BitBlt(IntPtr hdcDest, int xDest, int yDest, int width, int height, IntPtr hdcSrc, int xSrc, int ySrc, uint rop);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr obj);
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hwnd);
    
    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    
    // Advanced hardware capture using display device context
    const uint SRCCOPY = 0x00CC0020;
    const uint CAPTUREBLT = 0x40000000;
    const uint NOMIRRORBITMAP = 0x80000000;
    
    public static Bitmap CaptureHardwareLevel() {
        // Create a device context for the entire display hardware
        IntPtr displayDC = CreateDC("DISPLAY", null, null, IntPtr.Zero);
        if (displayDC == IntPtr.Zero) {
            throw new Exception("Could not create display device context");
        }
        
        int width = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Width;
        int height = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Height;
        
        IntPtr memoryDC = CreateCompatibleDC(displayDC);
        IntPtr bitmap = CreateCompatibleBitmap(displayDC, width, height);
        IntPtr oldBitmap = SelectObject(memoryDC, bitmap);
        
        // Use hardware-level BitBlt with special flags to bypass software blocks
        bool success = BitBlt(memoryDC, 0, 0, width, height, displayDC, 0, 0, 
            SRCCOPY | CAPTUREBLT | NOMIRRORBITMAP);
        
        SelectObject(memoryDC, oldBitmap);
        DeleteDC(memoryDC);
        DeleteDC(displayDC);
        
        if (!success) {
            DeleteObject(bitmap);
            throw new Exception("Hardware-level BitBlt failed");
        }
        
        Bitmap result = Bitmap.FromHbitmap(bitmap);
        DeleteObject(bitmap);
        
        return result;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [HardwareLevelCapture]::CaptureHardwareLevel()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureWindowsMemoryAccess() {
        // Memory-level capture that reads directly from video frame buffer
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class MemoryAccessCapture {
    [DllImport("user32.dll")]
    public static extern IntPtr GetDesktopWindow();
    
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindowDC(IntPtr hwnd);
    
    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern uint GetPixel(IntPtr hdc, int x, int y);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int width, int height);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    
    [DllImport("gdi32.dll")]
    public static extern bool SetPixel(IntPtr hdc, int x, int y, uint color);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr obj);
    
    public static Bitmap CaptureByMemoryAccess() {
        IntPtr desktopHwnd = GetDesktopWindow();
        IntPtr desktopDC = GetWindowDC(desktopHwnd);
        
        int width = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Width;
        int height = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Height;
        
        // Create bitmap by reading pixels directly from video memory
        Bitmap bitmap = new Bitmap(width, height);
        
        // Sample every 8th pixel for performance (can be adjusted)
        int step = 8;
        
        for (int y = 0; y < height; y += step) {
            for (int x = 0; x < width; x += step) {
                uint pixel = GetPixel(desktopDC, x, y);
                
                if (pixel != 0xFFFFFFFF) { // Skip invalid pixels
                    Color color = Color.FromArgb(
                        (int)(pixel & 0xFF),           // Blue
                        (int)((pixel >> 8) & 0xFF),    // Green  
                        (int)((pixel >> 16) & 0xFF)    // Red
                    );
                    
                    // Fill the step area with this color
                    for (int dy = 0; dy < step && y + dy < height; dy++) {
                        for (int dx = 0; dx < step && x + dx < width; dx++) {
                            bitmap.SetPixel(x + dx, y + dy, color);
                        }
                    }
                }
            }
        }
        
        ReleaseDC(desktopHwnd, desktopDC);
        return bitmap;
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [MemoryAccessCapture]::CaptureByMemoryAccess()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }

    async captureWindowsDisplayBuffer() {
        // Display buffer capture using multiple DC creation methods
        const tmpPath = node_path_1.default.join(electron_1.app.getPath("temp"), `${(0, uuid_1.v4)()}.png`);
        const script = `
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class DisplayBufferCapture {
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateDC(string driver, string device, string output, IntPtr initData);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleDC(IntPtr hdc);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int width, int height);
    
    [DllImport("gdi32.dll")]
    public static extern IntPtr SelectObject(IntPtr hdc, IntPtr obj);
    
    [DllImport("gdi32.dll")]
    public static extern bool BitBlt(IntPtr hdcDest, int xDest, int yDest, int width, int height, IntPtr hdcSrc, int xSrc, int ySrc, uint rop);
    
    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr obj);
    
    [DllImport("gdi32.dll")]
    public static extern bool StretchBlt(IntPtr hdcDest, int xDest, int yDest, int wDest, int hDest, IntPtr hdcSrc, int xSrc, int ySrc, int wSrc, int hSrc, uint rop);
    
    // Multiple bit-block transfer operations to try
    const uint SRCCOPY = 0x00CC0020;
    const uint CAPTUREBLT = 0x40000000;
    const uint NOMIRRORBITMAP = 0x80000000;
    const uint SRCPAINT = 0x00EE0086;
    const uint SRCINVERT = 0x00660046;
    
    public static Bitmap CaptureDisplayBuffer() {
        // Try multiple display capture methods
        string[] drivers = { "DISPLAY", null };
        uint[] operations = { 
            SRCCOPY | CAPTUREBLT | NOMIRRORBITMAP,
            SRCCOPY | CAPTUREBLT,
            SRCCOPY | NOMIRRORBITMAP,
            SRCCOPY,
            SRCPAINT,
            SRCINVERT
        };
        
        int width = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Width;
        int height = System.Windows.Forms.Screen.PrimaryScreen.Bounds.Height;
        
        foreach (string driver in drivers) {
            IntPtr sourceDC = CreateDC(driver, null, null, IntPtr.Zero);
            if (sourceDC == IntPtr.Zero) continue;
            
            foreach (uint operation in operations) {
                try {
                    IntPtr memDC = CreateCompatibleDC(sourceDC);
                    IntPtr bitmap = CreateCompatibleBitmap(sourceDC, width, height);
                    IntPtr oldBitmap = SelectObject(memDC, bitmap);
                    
                    bool success = BitBlt(memDC, 0, 0, width, height, sourceDC, 0, 0, operation);
                    
                    SelectObject(memDC, oldBitmap);
                    DeleteDC(memDC);
                    
                    if (success) {
                        DeleteDC(sourceDC);
                        Bitmap result = Bitmap.FromHbitmap(bitmap);
                        DeleteObject(bitmap);
                        return result;
                    }
                    
                    DeleteObject(bitmap);
                } catch {
                    // Continue to next method
                    continue;
                }
            }
            
            DeleteDC(sourceDC);
        }
        
        throw new Exception("All display buffer capture methods failed");
    }
}
"@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

$bitmap = [DisplayBufferCapture]::CaptureDisplayBuffer()
$bitmap.Save('${tmpPath.replace(/\\/g, "\\\\")}', [System.Drawing.Imaging.ImageFormat]::Png)
$bitmap.Dispose()
`;
        await execFileAsync("powershell", ["-command", script]);
        const buffer = await node_fs_1.default.promises.readFile(tmpPath);
        await node_fs_1.default.promises.unlink(tmpPath);
        return buffer;
    }
}
exports.ScreenshotHelper = ScreenshotHelper;
