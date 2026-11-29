import { AiCallError } from "../lib/ai-errors";

export interface RetryOptions {
    /** Total attempts including the first. */
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
    /** Epoch ms after which no further attempt is started. */
    deadlineAt?: number;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs `fn` until it succeeds, a non-retryable AiCallError is thrown, the attempt budget
 * is used, or the deadline passes. Delays grow exponentially and honour a retry-after hint.
 */
export async function withRetries<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions): Promise<T> {
    const now = options.now ?? Date.now;
    const sleep = options.sleep ?? defaultSleep;
    let lastError: unknown;

    for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
        try {
            return await fn(attempt);
        } catch (err) {
            lastError = err;
            const retryable = err instanceof AiCallError && err.retryable;
            if (!retryable || attempt === options.maxAttempts) break;

            const hint = err.retryAfterSeconds !== null ? err.retryAfterSeconds * 1000 : 0;
            const delay = Math.min(options.maxDelayMs, Math.max(hint, options.baseDelayMs * 2 ** (attempt - 1)));
            if (options.deadlineAt !== undefined && now() + delay >= options.deadlineAt) break;
            await sleep(delay);
        }
    }
    throw lastError;
}
