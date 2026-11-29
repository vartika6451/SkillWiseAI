import { describe, expect, test } from "bun:test";
import { AiCallError, classifyAiError, invalidOutput } from "../lib/ai-errors";
import { KeyedMutex } from "./mutex";
import { withRetries } from "./retry";

describe("classifyAiError", () => {
    test("rate limits, with a retry-after hint when present", () => {
        expect(classifyAiError({ status: 429, message: "Too many" }).kind).toBe("RATE_LIMIT");
        expect(classifyAiError(new Error("RESOURCE_EXHAUSTED: quota exceeded")).kind).toBe("RATE_LIMIT");
        const hinted = classifyAiError(new Error("429 rate limit. Please retry in 12.3s"));
        expect(hinted.retryAfterSeconds).toBe(13);
    });

    test("timeouts and outages are retryable", () => {
        expect(classifyAiError(new Error("request timed out")).kind).toBe("TIMEOUT");
        expect(classifyAiError({ status: 503, message: "x" }).kind).toBe("UNAVAILABLE");
        expect(classifyAiError(new Error("fetch failed")).kind).toBe("UNAVAILABLE");
        expect(classifyAiError({ status: 503, message: "x" }).retryable).toBe(true);
    });

    test("credential errors are not retryable", () => {
        const e = classifyAiError({ status: 403, message: "API key not valid" });
        expect(e.kind).toBe("AUTH");
        expect(e.retryable).toBe(false);
    });

    test("unknown errors are not retryable and AiCallError passes through", () => {
        expect(classifyAiError(new Error("weird")).retryable).toBe(false);
        const original = invalidOutput("bad");
        expect(classifyAiError(original)).toBe(original);
        expect(original.retryable).toBe(true);
    });
});

describe("withRetries", () => {
    const opts = { maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1000 };

    test("returns the first success without sleeping", async () => {
        const sleeps: number[] = [];
        const result = await withRetries(async () => "ok", { ...opts, sleep: async (ms) => void sleeps.push(ms) });
        expect(result).toBe("ok");
        expect(sleeps).toEqual([]);
    });

    test("retries retryable errors with exponential backoff, then succeeds", async () => {
        const sleeps: number[] = [];
        let calls = 0;
        const result = await withRetries(
            async () => {
                calls++;
                if (calls < 3) throw new AiCallError("busy", "UNAVAILABLE");
                return "done";
            },
            { ...opts, sleep: async (ms) => void sleeps.push(ms) },
        );
        expect(result).toBe("done");
        expect(calls).toBe(3);
        expect(sleeps).toEqual([100, 200]);
    });

    test("is bounded: gives up after maxAttempts and throws the last error", async () => {
        let calls = 0;
        await expect(
            withRetries(
                async () => {
                    calls++;
                    throw new AiCallError(`fail ${calls}`, "TIMEOUT");
                },
                { ...opts, sleep: async () => {} },
            ),
        ).rejects.toThrow("fail 3");
        expect(calls).toBe(3);
    });

    test("does not retry non-retryable errors", async () => {
        let calls = 0;
        await expect(
            withRetries(async () => {
                calls++;
                throw new AiCallError("bad key", "AUTH");
            }, { ...opts, sleep: async () => {} }),
        ).rejects.toThrow("bad key");
        expect(calls).toBe(1);
    });

    test("honours a retry-after hint but caps the delay", async () => {
        const sleeps: number[] = [];
        let calls = 0;
        await withRetries(
            async () => {
                calls++;
                if (calls === 1) throw new AiCallError("limit", "RATE_LIMIT", 5);
                if (calls === 2) throw new AiCallError("limit", "RATE_LIMIT", 60);
                return "ok";
            },
            { ...opts, maxDelayMs: 6000, sleep: async (ms) => void sleeps.push(ms) },
        );
        // 5s hint is honoured; the 60s hint is capped at maxDelayMs.
        expect(sleeps).toEqual([5000, 6000]);
    });

    test("stops early when the next delay would pass the deadline", async () => {
        let calls = 0;
        await expect(
            withRetries(
                async () => {
                    calls++;
                    throw new AiCallError("slow", "TIMEOUT");
                },
                { ...opts, deadlineAt: 150, now: () => 100, sleep: async () => {} },
            ),
        ).rejects.toThrow("slow");
        expect(calls).toBe(1);
    });
});

describe("KeyedMutex", () => {
    test("runs tasks for the same key one at a time, in order", async () => {
        const mutex = new KeyedMutex();
        const log: string[] = [];
        const task = (name: string, ms: number) => async () => {
            log.push(`start ${name}`);
            await new Promise((r) => setTimeout(r, ms));
            log.push(`end ${name}`);
        };
        await Promise.all([mutex.run("a", task("1", 20)), mutex.run("a", task("2", 1))]);
        expect(log).toEqual(["start 1", "end 1", "start 2", "end 2"]);
    });

    test("different keys run in parallel", async () => {
        const mutex = new KeyedMutex();
        const log: string[] = [];
        await Promise.all([
            mutex.run("a", async () => {
                log.push("a start");
                await new Promise((r) => setTimeout(r, 20));
                log.push("a end");
            }),
            mutex.run("b", async () => void log.push("b")),
        ]);
        expect(log).toEqual(["a start", "b", "a end"]);
    });

    test("a failing task does not block the next one", async () => {
        const mutex = new KeyedMutex();
        const failing = mutex.run("a", async () => {
            throw new Error("boom");
        });
        const next = mutex.run("a", async () => "fine");
        await expect(failing).rejects.toThrow("boom");
        await expect(next).resolves.toBe("fine");
    });
});
