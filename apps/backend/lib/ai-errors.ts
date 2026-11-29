export type AiErrorKind = "RATE_LIMIT" | "TIMEOUT" | "UNAVAILABLE" | "AUTH" | "INVALID_OUTPUT" | "UNKNOWN";

/** An AI call failure with a stable category, so callers can decide whether to retry. */
export class AiCallError extends Error {
    constructor(
        message: string,
        public readonly kind: AiErrorKind,
        public readonly retryAfterSeconds: number | null = null,
    ) {
        super(message);
        this.name = "AiCallError";
    }

    get retryable(): boolean {
        return this.kind === "RATE_LIMIT" || this.kind === "TIMEOUT" || this.kind === "UNAVAILABLE" || this.kind === "INVALID_OUTPUT";
    }
}

/** Raised when the model answered but the answer failed validation. */
export function invalidOutput(message: string): AiCallError {
    return new AiCallError(message, "INVALID_OUTPUT");
}

function statusOf(err: unknown): number | null {
    if (typeof err !== "object" || err === null) return null;
    const e = err as { status?: unknown; code?: unknown; error?: { code?: unknown } };
    for (const v of [e.status, e.code, e.error?.code]) {
        if (typeof v === "number") return v;
        if (typeof v === "string" && /^\d{3}$/.test(v)) return Number(v);
    }
    return null;
}

function retryAfterOf(message: string): number | null {
    const m = /retry(?:ing)?\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*s/i.exec(message);
    return m?.[1] ? Math.ceil(Number(m[1])) : null;
}

/** Converts any thrown value from an AI SDK call into an AiCallError. */
export function classifyAiError(err: unknown): AiCallError {
    if (err instanceof AiCallError) return err;

    const message = err instanceof Error ? err.message : String(err);
    const lower = message.toLowerCase();
    const status = statusOf(err);
    const retryAfter = retryAfterOf(message);

    if (status === 429 || lower.includes("resource_exhausted") || lower.includes("rate limit") || lower.includes("quota")) {
        return new AiCallError("AI rate limit reached", "RATE_LIMIT", retryAfter);
    }
    if (status === 401 || status === 403 || lower.includes("api key") || lower.includes("permission_denied")) {
        return new AiCallError("AI credentials were rejected", "AUTH");
    }
    if (status === 408 || status === 504 || lower.includes("timed out") || lower.includes("timeout") || lower.includes("deadline")) {
        return new AiCallError("AI request timed out", "TIMEOUT");
    }
    if (
        (status !== null && status >= 500) ||
        lower.includes("unavailable") ||
        lower.includes("overloaded") ||
        lower.includes("fetch failed") ||
        lower.includes("econnreset") ||
        lower.includes("enotfound") ||
        lower.includes("network")
    ) {
        return new AiCallError("AI service is unavailable", "UNAVAILABLE", retryAfter);
    }
    return new AiCallError(message, "UNKNOWN");
}
