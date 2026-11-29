import { ai } from "../gemini";
import type { GenerateJson } from "../interview-config/planning";

/** Models tried in order. Override with GEMINI_MODELS="model-a,model-b". */
const DEFAULT_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];

function getModels(): string[] {
    const fromEnv = process.env.GEMINI_MODELS?.split(",")
        .map((m) => m.trim())
        .filter(Boolean);
    return fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_MODELS;
}

/**
 * Asks Gemini for a JSON response, falling back through the configured models.
 * Throws when no model returns text, or when GEMINI_API_KEY is not configured.
 */
export const generateJsonWithGemini: GenerateJson = async (prompt) => {
    if (!(process.env.GEMINI_API_KEY || process.env.GEMINI_APIKEY)) {
        throw new Error("GEMINI_API_KEY is not configured");
    }

    let lastError: unknown;
    for (const model of getModels()) {
        try {
            const response = await ai.models.generateContent({
                model,
                contents: prompt,
                config: { responseMimeType: "application/json" },
            });
            if (response.text) return { text: response.text, model };
            lastError = new Error(`Model ${model} returned no text`);
        } catch (err) {
            console.warn(`⚠️ Model ${model} failed:`, err instanceof Error ? err.message : String(err));
            lastError = err;
        }
    }
    throw lastError instanceof Error ? lastError : new Error("All Gemini models failed");
};
