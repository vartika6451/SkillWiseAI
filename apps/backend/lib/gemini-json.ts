import { ai } from "../gemini";
import type { GenerateJson } from "../interview-config/planning";
import { AiCallError, classifyAiError } from "./ai-errors";

/** Models tried in order. Override with GEMINI_MODELS="model-a,model-b". */
const DEFAULT_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];
const DEFAULT_TIMEOUT_MS = 20_000;

function getModels(): string[] {
    const fromEnv = process.env.GEMINI_MODELS?.split(",")
        .map((m) => m.trim())
        .filter(Boolean);
    return fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_MODELS;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new AiCallError(`AI request timed out after ${ms}ms`, "TIMEOUT")), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Asks Gemini for a JSON response, falling back through the configured models.
 * Failures are thrown as AiCallError so callers can tell rate limits and timeouts apart.
 */
export const generateJsonWithGemini: GenerateJson = async (prompt, options) => {
    if (!(process.env.GEMINI_API_KEY || process.env.GEMINI_APIKEY)) {
        throw new AiCallError("GEMINI_API_KEY is not configured", "AUTH");
    }

    const contents: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
    if (options?.image) contents.push({ inlineData: { data: options.image.data, mimeType: options.image.mimeType } });
    contents.push(prompt);

    let lastError: AiCallError | undefined;
    for (const model of getModels()) {
        try {
            const response = await withTimeout(
                ai.models.generateContent({
                    model,
                    contents,
                    config: { responseMimeType: "application/json" },
                }),
                options?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
            );
            if (response.text) return { text: response.text, model };
            lastError = new AiCallError(`Model ${model} returned no text`, "UNAVAILABLE");
        } catch (err) {
            lastError = classifyAiError(err);
            console.warn(`⚠️ Model ${model} failed (${lastError.kind}):`, lastError.message);
            // Credentials are wrong for every model, so stop trying.
            if (lastError.kind === "AUTH") break;
        }
    }
    throw lastError ?? new AiCallError("All Gemini models failed", "UNKNOWN");
};
