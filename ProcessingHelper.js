"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProcessingHelper = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const axios_1 = __importDefault(require("axios"));
const electron_1 = require("electron");
const path_1 = __importDefault(require("path"));
const { GoogleGenerativeAI } = require("@google/generative-ai");

// Lightweight key rotation manager to spread traffic across multiple API keys
class KeyManager {
    constructor(keys) {
        this.keys = (keys || [])
            .filter(Boolean)
            .map((key, idx) => ({
            id: `key_${idx + 1}`,
            value: key,
            cooldownUntil: 0,
            backoffMs: 5000,
            failures429: 0,
            failures5xx: 0,
            success: 0,
            lastUsed: 0,
        }));
        if (this.keys.length === 0) {
            throw new Error("No API keys provided for KeyManager");
        }
    }
    selectKey() {
        const now = Date.now();
        const available = this.keys.filter((k) => now >= k.cooldownUntil);
        if (available.length === 0) {
            // All keys cooling down; pick the one that becomes available first
            const next = this.keys.reduce((a, b) => (a.cooldownUntil <= b.cooldownUntil ? a : b));
            const wait = Math.max(0, next.cooldownUntil - now);
            return { key: next, waitMs: wait };
        }
        // Choose the least recently used available key
        available.sort((a, b) => (a.lastUsed || 0) - (b.lastUsed || 0));
        return { key: available[0], waitMs: 0 };
    }
    markSuccess(key) {
        key.success += 1;
        key.failures429 = 0;
        key.failures5xx = 0;
        key.backoffMs = 5000; // Reset backoff on success
        key.lastUsed = Date.now();
    }
    markThrottle(key) {
        key.failures429 += 1;
        key.backoffMs = Math.min(120000, key.backoffMs * 2); // Exponential backoff, cap at 2m
        key.cooldownUntil = Date.now() + key.backoffMs;
        key.lastUsed = Date.now();
    }
    markServerError(key) {
        key.failures5xx += 1;
        // Mild backoff for transient server errors
        const bump = Math.max(2000, Math.floor(key.backoffMs * 1.2));
        key.backoffMs = Math.min(60000, bump);
        key.cooldownUntil = Date.now() + key.backoffMs;
        key.lastUsed = Date.now();
    }
}

// Load environment variables
// In packaged apps, the .env file is in the extraResources directory
const isDev = !electron_1.app.isPackaged;
let envPath;

if (isDev) {
    envPath = path_1.default.join(__dirname, '.env');
} else {
    envPath = path_1.default.join(process.resourcesPath, '.env');
}

try {
    require('dotenv').config({ path: envPath });
    console.log('Loaded .env from:', envPath);
} catch (error) {
    console.warn('Could not load .env file from', envPath, ':', error.message);
}

// Initialize Gemini AI
// Support multiple keys for rotation: GEMINI_API_KEYS="key1,key2" or GEMINI_API_KEY (single)
const parsedKeys = (process.env.GEMINI_API_KEYS || "")
    .split(/[,\s]+/)
    .map(k => k.trim())
    .filter(Boolean);
if (!parsedKeys.length && process.env.GEMINI_API_KEY) {
    parsedKeys.push(process.env.GEMINI_API_KEY.trim());
}
if (parsedKeys.length === 0) {
    console.error('Environment variables:', Object.keys(process.env).filter(key => key.includes('GEMINI')));
    throw new Error('GEMINI_API_KEYS (comma separated) or GEMINI_API_KEY must be set in .env');
}
const keyManager = new KeyManager(parsedKeys);

// Helper to sleep
function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// Generate content with automatic key rotation, handling 429/5xx gracefully
async function generateWithRotation(promptParts, modelName, signal) {
    const { key, waitMs } = keyManager.selectKey();
    if (waitMs > 0) {
        await delay(waitMs);
    }
    const client = new GoogleGenerativeAI(key.value);
    const model = client.getGenerativeModel({ model: modelName });
    try {
        const result = await model.generateContent(promptParts, { signal });
        keyManager.markSuccess(key);
        return result;
    }
    catch (error) {
        const message = error?.message || "";
        const status = error?.status || error?.response?.status;
        if (status === 429 || message.includes("429")) {
            keyManager.markThrottle(key);
        }
        else if (status >= 500 && status < 600) {
            keyManager.markServerError(key);
        }
        else {
            // Non-rate-limit error: keep key but bump lastUsed
            key.lastUsed = Date.now();
        }
        throw error;
    }
}
class ProcessingHelper {
    constructor(deps) {
        // AbortControllers for API requests
        this.currentProcessingAbortController = null;
        this.currentExtraProcessingAbortController = null;
        this.currentQuestionType = "CODING"; // Default to coding, will be set during analysis
        this.deps = deps;
        this.screenshotHelper = deps.getScreenshotHelper();
    }
    async waitForInitialization(mainWindow) {
        let attempts = 0;
        const maxAttempts = 50; // 5 seconds total
        while (attempts < maxAttempts) {
            const isInitialized = await mainWindow.webContents.executeJavaScript("window.__IS_INITIALIZED__");
            if (isInitialized)
                return;
            await new Promise((resolve) => setTimeout(resolve, 100));
            attempts++;
        }
        throw new Error("App failed to initialize after 5 seconds");
    }
    async getLanguage() {
        const mainWindow = this.deps.getMainWindow();
        if (!mainWindow)
            return "python";
        try {
            await this.waitForInitialization(mainWindow);
            const language = await mainWindow.webContents.executeJavaScript("window.__LANGUAGE__");
            if (typeof language !== "string" ||
                language === undefined ||
                language === null) {
                console.warn("Language not properly initialized");
                return "python";
            }
            return language;
        }
        catch (error) {
            console.error("Error getting language:", error);
            return "python";
        }
    }
    async processScreenshots() {
        const mainWindow = this.deps.getMainWindow();
        if (!mainWindow)
            return;
        const view = this.deps.getView();
        console.log("Processing screenshots in view:", view);
        if (view === "queue") {
            mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_START);
            const screenshotQueue = this.screenshotHelper.getScreenshotQueue();
            console.log("Processing main queue screenshots:", screenshotQueue);
            if (screenshotQueue.length === 0) {
                mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
                return;
            }
            try {
                // Initialize AbortController
                this.currentProcessingAbortController = new AbortController();
                const { signal } = this.currentProcessingAbortController;
                const screenshots = await Promise.all(screenshotQueue.map(async (path) => ({
                    path,
                    preview: await this.screenshotHelper.getImagePreview(path),
                    data: node_fs_1.default.readFileSync(path).toString("base64")
                })));
                const result = await this.processScreenshotsHelper(screenshots, signal);
                
                console.log("📊 Processing helper result:", JSON.stringify(result, null, 2));
                console.log("✅ Processing success status:", result.success);
                
                if (!result.success) {
                    console.log("❌ Processing failed:", result.error);
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, result.error);
                    // Reset view back to queue on error
                    console.log("Resetting view to queue due to error");
                    this.deps.setView("queue");
                    return;
                }
                // Only set view to solutions if processing succeeded
                console.log("🎉 Setting view to solutions after successful processing");
                // Note: We now send individual SOLUTION_GENERATED and EXPLANATION_GENERATED events
                // instead of SOLUTION_SUCCESS to avoid overwriting the displayed content
                this.deps.setView("solutions");
            }
            catch (error) {
                mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, error);
                console.error("Processing error:", error);
                if (axios_1.default.isCancel(error)) {
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, "Processing was canceled by the user.");
                }
                else {
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, error.message || "Server error. Please try again.");
                }
                // Reset view back to queue on error
                console.log("Resetting view to queue due to error");
                this.deps.setView("queue");
            }
            finally {
                this.currentProcessingAbortController = null;
            }
        }
        else if (view === "solutions") {
            const extraScreenshotQueue = this.screenshotHelper.getExtraScreenshotQueue();
            console.log("Processing extra queue screenshots:", extraScreenshotQueue);
            if (extraScreenshotQueue.length === 0) {
                mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
                return;
            }
            mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_START);
            // Initialize AbortController
            this.currentExtraProcessingAbortController = new AbortController();
            const { signal } = this.currentExtraProcessingAbortController;
            try {
                const screenshots = await Promise.all([
                    ...this.screenshotHelper.getScreenshotQueue(),
                    ...extraScreenshotQueue
                ].map(async (path) => ({
                    path,
                    preview: await this.screenshotHelper.getImagePreview(path),
                    data: node_fs_1.default.readFileSync(path).toString("base64")
                })));
                console.log("Combined screenshots for processing:", screenshots.map((s) => s.path));
                const result = await this.processExtraScreenshotsHelper(screenshots, signal);
                if (result.success) {
                    this.deps.setHasDebugged(true);
                    // Clear the extra screenshot queue after successful debug processing
                    // This matches the behavior of main queue processing and prevents
                    // screenshots from persisting in the UI after processing
                    this.screenshotHelper.clearExtraScreenshotQueue();
                    console.log("Cleared extra screenshot queue after successful debug processing");
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_SUCCESS, result.data);
                }
                else {
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_ERROR, result.error);
                }
            }
            catch (error) {
                if (axios_1.default.isCancel(error)) {
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_ERROR, "Extra processing was canceled by the user.");
                }
                else {
                    mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.DEBUG_ERROR, error.message);
                }
            }
            finally {
                this.currentExtraProcessingAbortController = null;
            }
        }
    }
    async processScreenshotsHelper(screenshots, signal) {
        console.log("🔧 Starting processScreenshotsHelper");
        console.log("📸 Processing", screenshots.length, "screenshots");
        
        try {
            const language = await this.getLanguage();
            console.log("🗣️ Language detected:", language);
            
            // Prepare images for Gemini API
            const imageParts = screenshots.map(screenshot => ({
                inlineData: {
                    data: screenshot.data,
                    mimeType: "image/png"
                }
            }));

            // Step 1: Generate solution code first
            console.log("🔍 Step 1: Generating solution code...");
            const solutionResult = await this.generateSolution(imageParts, language, signal);
            
            if (!solutionResult.success) {
                return solutionResult;
            }

            const mainWindow = this.deps.getMainWindow();
            if (mainWindow) {
                // Send solution generated event
                console.log("📤 Sending SOLUTION_GENERATED event");
                console.log("📝 Solution length:", solutionResult.data.solution.length);
                console.log("📝 Solution preview:", solutionResult.data.solution.substring(0, 100) + "...");
                mainWindow.webContents.send('SOLUTION_GENERATED', { solution: solutionResult.data.solution });
            }

            // Step 2: Generate explanation based on the solution
            console.log("📝 Step 2: Generating explanation for the solution...");
            const explanationResult = await this.generateExplanation(solutionResult.data.solution, language, signal);

            if (mainWindow) {
                // Send explanation generated event
                console.log("📤 Sending EXPLANATION_GENERATED event");
                mainWindow.webContents.send('EXPLANATION_GENERATED', { explanation: explanationResult.explanation });
            }

            // Return combined result
            const combinedResult = {
                solution: solutionResult.data.solution,
                explanation: explanationResult.explanation
            };

            console.log("🚀 Returning successful result with combined data");
            return { success: true, data: combinedResult };
        }
        catch (error) {
            console.error("❌ Outer catch - processScreenshotsHelper error:", error);
            console.error("❌ Outer error details:", error.message, error.stack);
            return {
                success: false,
                error: error.message || "Failed to process screenshots"
            };
        }
    }

    async generateSolution(imageParts, language, signal) {
        try {
            // First, analyze if this is a coding problem or MCQ and count questions
            const analysisPrompt = `Analyze the provided screenshots and determine the type and number of questions:

1. If it's a CODING problem (requires writing code), respond with: TYPE:CODING COUNT:X
2. If it's a MULTIPLE CHOICE QUESTION (single or multiple selection), respond with: TYPE:MCQ COUNT:X
3. If there are MIXED types (both coding and MCQ), respond with: TYPE:MIXED COUNT:X

Replace X with the actual number of questions you see in the screenshot(s).

Look for indicators like:
- Code editor interfaces, programming problems, algorithm questions = CODING
- Multiple choice options (A, B, C, D or 1, 2, 3, 4 or numbered/lettered lists) = MCQ
- Keywords like "Select the correct answer", "Choose the best option", "Which of the following", "Select ALL that apply", "Choose all correct answers" = MCQ
- Radio buttons, checkboxes, or option lists = MCQ
- Question numbers like "1.", "2.", "Q1:", "Question 1:" = Multiple questions
- Separate problem statements or distinct question sections = Multiple questions

Count carefully and include ALL questions visible in the screenshot(s).

Respond with only "TYPE:[CODING|MCQ|MIXED] COUNT:[number]"`;

            console.log("🔍 Analyzing question type...");
            const analysisResult = await generateWithRotation([analysisPrompt, ...imageParts], "gemini-2.5-flash", signal);
            const analysisText = analysisResult.response.text().trim();
            
            console.log("📝 Analysis result:", analysisText);
            
            // Parse the analysis result
            const typeMatch = analysisText.match(/TYPE:(\w+)/);
            const countMatch = analysisText.match(/COUNT:(\d+)/);
            
            const questionType = typeMatch ? typeMatch[1] : 'CODING';
            const questionCount = countMatch ? parseInt(countMatch[1]) : 1;
            
            console.log("📝 Question type detected:", questionType);
            console.log("📝 Question count detected:", questionCount);
            
            // Store question type for explanation generation
            this.currentQuestionType = questionType === "MCQ" ? "MCQ" : questionType === "MIXED" ? "MIXED" : "CODING";

            let solutionPrompt;
            
            if (this.currentQuestionType === "MCQ") {
                // Handle MCQ (both single and multiple choice, multiple questions)
                if (questionCount > 1) {
                    solutionPrompt = `You are an expert helping someone solve multiple choice questions.

Analyze the provided screenshots which show ${questionCount} multiple choice questions.

For EACH question, provide your response in the following format:

QUESTION 1:
QUESTION TYPE: Multiple Choice Question
CORRECT ANSWER(S): [List the correct option(s) - for single choice: "A" or "B", for multiple choice: "A and C" or "A, B, D"]
EXPLANATION: [Brief explanation of why this/these option(s) is/are correct and why others are wrong]

QUESTION 2:
QUESTION TYPE: Multiple Choice Question
CORRECT ANSWER(S): [List the correct option(s)]
EXPLANATION: [Brief explanation]

... continue for all ${questionCount} questions

Instructions:
1. Answer ALL ${questionCount} questions visible in the screenshot(s)
2. Number each question clearly (QUESTION 1:, QUESTION 2:, etc.)
3. Carefully read each question to determine if it's asking for ONE correct answer (single choice) or MULTIPLE correct answers (multiple choice)
4. Look for keywords like "Select ALL that apply", "Choose all correct answers" (multiple choice) vs "Which is correct", "Select the best answer" (single choice)
5. If single choice: provide only ONE correct option (e.g., "A" or "B")
6. If multiple choice: provide ALL correct options (e.g., "A and C" or "A, B, D")
7. Provide clear reasoning for your choice(s) and explain why incorrect options are wrong

Return only the formatted response as shown above, no JSON formatting, no markdown code blocks.`;
                } else {
                    solutionPrompt = `You are an expert helping someone solve a multiple choice question.

Analyze the provided screenshots which show a multiple choice question (could be single choice or multiple choice).

Provide your response in the following format:

QUESTION TYPE: Multiple Choice Question

CORRECT ANSWER(S): [List the correct option(s) - for single choice: "A" or "B", for multiple choice: "A and C" or "A, B, D"]

EXPLANATION: [Brief explanation of why this/these option(s) is/are correct and why others are wrong]

Instructions:
1. Carefully read the question to determine if it's asking for ONE correct answer (single choice) or MULTIPLE correct answers (multiple choice)
2. Look for keywords like "Select ALL that apply", "Choose all correct answers", "Which of the following are true" (multiple choice) vs "Which is correct", "Select the best answer" (single choice)
3. If single choice: provide only ONE correct option (e.g., "A" or "B")
4. If multiple choice: provide ALL correct options (e.g., "A and C" or "A, B, D")
5. Provide clear reasoning for your choice(s) and explain why incorrect options are wrong
6. Be precise about whether partial credit applies or if all options must be selected

Return only the formatted response as shown above, no JSON formatting, no markdown code blocks.`;
                }
            } else if (this.currentQuestionType === "MIXED") {
                // Handle mixed questions (both coding and MCQ)
                solutionPrompt = `You are an expert helping someone solve multiple questions of different types.

Analyze the provided screenshots which show ${questionCount} questions that include both CODING problems and MULTIPLE CHOICE questions.

For EACH question, provide your response in the appropriate format:

For CODING questions:
QUESTION X: [Type: Coding Problem]
[Complete, working ${language} solution code with helpful inline comments]

For MCQ questions:
QUESTION Y: [Type: Multiple Choice Question]
CORRECT ANSWER(S): [List the correct option(s)]
EXPLANATION: [Brief explanation]

Instructions:
1. Answer ALL ${questionCount} questions visible in the screenshot(s)
2. Clearly identify each question number and type
3. For coding questions: Provide syntactically correct ${language} code that handles edge cases
4. For MCQ questions: Determine if single or multiple choice and provide appropriate answers
5. Ensure each answer is complete and addresses the specific question requirements

Return only the formatted responses as shown above, no JSON formatting, no markdown code blocks.`;
            } else {
                // Handle coding problems (single or multiple)
                if (questionCount > 1) {
                    solutionPrompt = `You are an expert ${language} programmer helping someone solve multiple coding interview questions. 

Analyze the provided screenshots which show ${questionCount} coding problems.

For EACH problem, provide a complete, working ${language} solution. Format your response as:

QUESTION 1:
[Complete, working ${language} solution code for the first problem]

QUESTION 2:
[Complete, working ${language} solution code for the second problem]

... continue for all ${questionCount} questions

Make sure each solution:
1. Is syntactically correct ${language} code
2. Handles edge cases appropriately  
3. Follows best practices
4. Is optimized for the problem constraints
5. Includes helpful inline comments within the code
6. Is clearly separated and numbered

Return only the clean code solutions with question numbers, no JSON formatting, no markdown code blocks, no additional text.`;
                } else {
                    // Create the prompt for generating solution code only
                    solutionPrompt = `You are an expert ${language} programmer helping someone solve a coding interview question. 

Analyze the provided screenshots which show a coding problem and any related information. 

Provide ONLY a complete, working ${language} solution code. Do not include any explanation, comments about the approach, complexity analysis, or test cases.

Make sure the solution is:
1. Syntactically correct ${language} code
2. Handles edge cases appropriately  
3. Follows best practices
4. Is optimized for the problem constraints
5. Includes helpful inline comments within the code

Return only the clean code solution, no JSON formatting, no markdown code blocks, no additional text.`;
                }
            }

            console.log("🔄 Sending solution request to Gemini API...");
            console.log("📸 Number of images being processed:", imageParts.length);
            
            // Generate content with images using rotating keys (Gemini 2.5 Flash)
            const result = await generateWithRotation([solutionPrompt, ...imageParts], "gemini-2.5-flash", signal);
            const responseText = result.response.text().trim();
            
            console.log("✅ Received solution response from Gemini API");
            console.log("📝 Raw solution response:", responseText.substring(0, 200) + "...");
            console.log("📏 Solution response length:", responseText.length);

            if (this.currentQuestionType === "MCQ") {
                // For MCQ, return the formatted response as-is
                console.log("🚀 Returning MCQ solution result");
                return { success: true, data: { solution: responseText, type: "MCQ", questionCount: questionCount } };
            } else if (this.currentQuestionType === "MIXED") {
                // For mixed questions, return the formatted response as-is
                console.log("🚀 Returning MIXED solution result");
                return { success: true, data: { solution: responseText, type: "MIXED", questionCount: questionCount } };
            } else {
                // Clean the response for coding problems - remove any markdown formatting if present
                let cleanSolution = responseText;
                if (cleanSolution.startsWith('```')) {
                    // Remove markdown code blocks
                    cleanSolution = cleanSolution.replace(/^```[\w]*\s*/, '').replace(/\s*```$/, '');
                    console.log("🧹 Removed markdown wrapper from solution");
                }

                // Additional validation and cleaning for code
                if (!cleanSolution || cleanSolution.trim().length === 0) {
                    console.error("❌ Empty solution received from Gemini API");
                    return {
                        success: false,
                        error: "Empty solution received from AI. Please try again."
                    };
                }

                // Validate that it looks like code (basic check)
                const hasCodeStructure = cleanSolution.includes('def ') || 
                                       cleanSolution.includes('class ') || 
                                       cleanSolution.includes('function ') ||
                                       cleanSolution.includes('public ') ||
                                       cleanSolution.includes('private ') ||
                                       cleanSolution.includes('let ') ||
                                       cleanSolution.includes('const ') ||
                                       cleanSolution.includes('var ') ||
                                       cleanSolution.includes('import ') ||
                                       cleanSolution.includes('#include') ||
                                       cleanSolution.includes('export ') ||
                                       cleanSolution.includes('useState') ||
                                       cleanSolution.includes('useEffect') ||
                                       cleanSolution.includes('return (') ||
                                       cleanSolution.includes('<div') ||
                                       cleanSolution.includes('</') ||
                                       cleanSolution.includes('React');

                if (!hasCodeStructure) {
                    console.warn("⚠️ Solution doesn't appear to contain typical code structure");
                    console.warn("⚠️ Solution content preview:", cleanSolution.substring(0, 200));
                }

                console.log("🚀 Returning coding solution result");
                return { success: true, data: { solution: cleanSolution, type: "CODING", questionCount: questionCount } };
            }
        }
        catch (error) {
            console.error("❌ Solution generation error:", error);
            console.error("❌ Error details:", error.message, error.stack);
            return {
                success: false,
                error: error.message || "Failed to generate solution with Gemini API"
            };
        }
    }

    async generateExplanation(solutionContent, language, signal) {
        try {
            // For MCQ or MIXED, skip detailed explanation generation
            if (this.currentQuestionType === "MCQ" || this.currentQuestionType === "MIXED") {
                console.log("🚀 Skipping detailed explanation for MCQ/MIXED questions");
                return { explanation: "Answers provided above with reasoning included." };
            }
            
            // Create the prompt for generating explanation based on the solution - interview format
            const explanationPrompt = `You are an expert ${language} programmer helping someone prepare for a coding interview. Generate a natural, conversational explanation that sounds like a candidate thinking through and solving the problem during an interview.

Here is the ${language} solution code:
\`\`\`${language}
${solutionContent}
\`\`\`

Provide a NATURAL, interview-style explanation in PLAIN TEXT format only. Structure it as if you're speaking to an interviewer and thinking through the problem step by step. Use conversational language with phrases like "So first, let me understand...", "I'm thinking...", "Actually, let me optimize this...", etc.

Write the explanation as a continuous narrative that flows naturally, including:

1. PROBLEM UNDERSTANDING (2-3 sentences): Start by demonstrating you understand what the problem is asking for. Use phrases like "So looking at this problem, I need to..." or "Let me break down what we're trying to accomplish here..."

2. INITIAL APPROACH & ANALYSIS (3-4 sentences): Begin with a brute force approach. Explain it naturally: "My first thought would be to..." Then analyze why it's not optimal: "But I realize this approach would be inefficient because..." Include time and space complexity.

3. OPTIMIZATION THINKING (4-5 sentences): Show your thought process of improving the solution. Use phrases like "Actually, I can optimize this by..." or "Let me think of a better way..." Explain 1-2 intermediate approaches with their complexities and trade-offs.

4. FINAL OPTIMIZED SOLUTION (5-6 sentences): Explain your final approach thoroughly. Walk through the key steps: "So here's what I'll do..." Include time and space complexity analysis and explain why this is optimal.

5. EDGE CASES & CONSIDERATIONS (2-3 sentences): Discuss important edge cases naturally: "Now, I need to make sure my solution handles..." or "One thing to watch out for is..."

6. POTENTIAL FOLLOW-UP QUESTIONS (2-3 sentences): End with common follow-up questions an interviewer might ask and your responses: "If you asked me about... I would say..." or "A follow-up question you might have is..."

Keep the entire explanation between 300-400 words. Make it sound natural and conversational, as if you're actually speaking to an interviewer and demonstrating your problem-solving thought process.

Return only the plain text explanation in a natural, spoken format. No JSON, no markdown, no headers or bullet points.`;

            console.log("📝 Sending explanation request to Gemini API...");
            
            // Generate explanation with key rotation
            const result = await generateWithRotation([explanationPrompt], "gemini-2.5-flash", signal);
            const explanationText = result.response.text().trim();
            
            console.log("✅ Received explanation response from Gemini API");
            console.log("📝 Explanation length:", explanationText.length);

            console.log("🚀 Returning explanation result");
            return { explanation: explanationText };
        }
        catch (error) {
            console.error("❌ Explanation generation error:", error);
            console.error("❌ Error details:", error.message, error.stack);
            // Return a fallback explanation if generation fails
            const fallbackExplanation = this.currentQuestionType === "MCQ" 
                ? "MCQ answer provided above."
                : "Generated solution based on the provided screenshots. The solution follows standard algorithms and best practices for this type of problem.";
            return { explanation: fallbackExplanation };
        }
    }
    async processExtraScreenshotsHelper(screenshots, signal) {
        try {
            const language = await this.getLanguage();
            
            // Prepare images for Gemini API
            const imageParts = screenshots.map(screenshot => ({
                inlineData: {
                    data: screenshot.data,
                    mimeType: "image/png"
                }
            }));

            // Create the prompt for debugging - simplified without complexity analysis
            const prompt = `You are an expert ${language} programmer helping someone debug their code solution.

Analyze the provided screenshots which show:
1. The original coding problem
2. A previous solution attempt
3. Any error messages or test failures
4. Additional context or debugging information

Please provide debugging help in the following JSON format:
{
    "correctedSolution": "Complete corrected ${language} code solution",
    "explanation": "Explanation of the fixes and improvements made, including what went wrong in the previous solution and how the corrected version addresses those issues"
}
Focus on:
1. Identifying bugs or logic errors
2. Fixing edge case handling
3. Improving performance if needed
4. Ensuring the solution handles all test cases

Return only the JSON response, no additional text.`;

            try {
                // Generate content with images using rotating keys
                const result = await generateWithRotation([prompt, ...imageParts], "gemini-2.5-flash", signal);
                const responseText = result.response.text();
                
                // Parse the JSON response
                let parsedResponse;
                try {
                    // Clean the response text - remove markdown code block wrappers if present
                    let cleanedResponse = responseText.trim();
                    if (cleanedResponse.startsWith('```json')) {
                        cleanedResponse = cleanedResponse.replace(/^```json\s*/, '').replace(/\s*```$/, '');
                        console.log("🧹 Debug: Removed markdown wrapper from response");
                    } else if (cleanedResponse.startsWith('```')) {
                        cleanedResponse = cleanedResponse.replace(/^```\s*/, '').replace(/\s*```$/, '');
                        console.log("🧹 Debug: Removed generic markdown wrapper from response");
                    }
                    
                    parsedResponse = JSON.parse(cleanedResponse);
                } catch (parseError) {
                    // If JSON parsing fails, create a structured response
                    parsedResponse = {
                        correctedSolution: responseText,
                        explanation: "Generated debugging solution based on the provided screenshots"
                    };
                }

                return { success: true, data: parsedResponse };
            }
            catch (error) {
                console.error("Gemini API error:", error);
                return {
                    success: false,
                    error: error.message || "Failed to debug screenshots with Gemini API"
                };
            }
        }
        catch (error) {
            return {
                success: false,
                error: error.message || "Failed to process debugging request"
            };
        }
    }
    cancelOngoingRequests() {
        let wasCancelled = false;
        if (this.currentProcessingAbortController) {
            this.currentProcessingAbortController.abort();
            this.currentProcessingAbortController = null;
            wasCancelled = true;
        }
        if (this.currentExtraProcessingAbortController) {
            this.currentExtraProcessingAbortController.abort();
            this.currentExtraProcessingAbortController = null;
            wasCancelled = true;
        }
        // Reset hasDebugged flag
        this.deps.setHasDebugged(false);
        // Clear any pending state
        this.deps.setProblemInfo(null);
        const mainWindow = this.deps.getMainWindow();
        if (wasCancelled && mainWindow && !mainWindow.isDestroyed()) {
            // Send a clear message that processing was cancelled
            mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.NO_SCREENSHOTS);
        }
    }

    async processText(text) {
        const mainWindow = this.deps.getMainWindow();
        if (!mainWindow) return;

        console.log("Processing text input:", text.substring(0, 50) + "...");
        
        // Notify start
        mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_START);
        
        try {
            // Initialize AbortController
            this.currentProcessingAbortController = new AbortController();
            const { signal } = this.currentProcessingAbortController;
            
            // Step 1: Generate solution from text
            console.log("🔍 Step 1: Generating solution from text...");
            const solutionResult = await this.generateSolutionFromText(text, signal);
            
            if (!solutionResult.success) {
                throw new Error(solutionResult.error);
            }

            // Send solution generated event
            console.log("📤 Sending SOLUTION_GENERATED event");
            mainWindow.webContents.send('SOLUTION_GENERATED', { solution: solutionResult.data.solution });

            // Step 2: Generate explanation
            console.log("📝 Step 2: Generating explanation...");
            const explanationResult = await this.generateExplanation(solutionResult.data.solution, "text", signal);

            // Send explanation generated event
            console.log("📤 Sending EXPLANATION_GENERATED event");
            mainWindow.webContents.send('EXPLANATION_GENERATED', { explanation: explanationResult.explanation });

            // Set view to solutions
            this.deps.setView("solutions");
            
        } catch (error) {
            console.error("Processing text error:", error);
            mainWindow.webContents.send(this.deps.PROCESSING_EVENTS.INITIAL_SOLUTION_ERROR, error.message || "Failed to process text");
        } finally {
            this.currentProcessingAbortController = null;
        }
    }

    async generateSolutionFromText(text, signal) {
        try {
            const prompt = `You are an expert coding assistant.
            
            Please solve the following problem or answer the question:
            
            ${text}
            
            If it is a coding problem, provide the solution code in the appropriate language.
            If it is a question, provide a clear and concise answer.
            
            Return ONLY the solution code or the direct answer. Do not include markdown code blocks (like \`\`\`python ... \`\`\`) unless necessary for the code itself, but try to keep it clean.`;
            
            const result = await generateWithRotation([prompt], "gemini-2.5-flash", signal);
            const response = result.response.text();
            
            return { success: true, data: { solution: response } };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}
exports.ProcessingHelper = ProcessingHelper;
