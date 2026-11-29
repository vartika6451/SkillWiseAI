import { describe, expect, test } from "bun:test";
import {
    ABSOLUTE_MAX_QUESTIONS,
    buildTimer,
    currentElapsedSeconds,
    evaluateCompletion,
    isWrapUpNear,
    normalizeStatus,
    planTransition,
    storedStatusesFor,
    type InterviewAction,
} from "./state";
import type { InterviewState } from "./types";

const ACTIONS: InterviewAction[] = ["start", "pause", "resume", "end", "cancel"];
const STATES: InterviewState[] = ["CREATED", "IN_PROGRESS", "PAUSED", "COMPLETED", "CANCELLED"];

describe("normalizeStatus", () => {
    test("treats PENDING as CREATED and Pre as unconfigured", () => {
        expect(normalizeStatus("PENDING")).toBe("CREATED");
        expect(normalizeStatus("CREATED")).toBe("CREATED");
        expect(normalizeStatus("Pre")).toBe("UNCONFIGURED");
        expect(normalizeStatus("garbage")).toBe("UNCONFIGURED");
        for (const s of ["IN_PROGRESS", "PAUSED", "COMPLETED", "CANCELLED"] as const) expect(normalizeStatus(s)).toBe(s);
    });

    test("storedStatusesFor CREATED includes the legacy value", () => {
        expect(storedStatusesFor("CREATED")).toEqual(["CREATED", "PENDING"]);
        expect(storedStatusesFor("PAUSED")).toEqual(["PAUSED"]);
    });
});

describe("planTransition", () => {
    // [action, from, expected target] for every legal, state-changing transition
    const legal: Array<[InterviewAction, InterviewState, InterviewState]> = [
        ["start", "CREATED", "IN_PROGRESS"],
        ["pause", "IN_PROGRESS", "PAUSED"],
        ["resume", "PAUSED", "IN_PROGRESS"],
        ["end", "IN_PROGRESS", "COMPLETED"],
        ["end", "PAUSED", "COMPLETED"],
        ["cancel", "CREATED", "CANCELLED"],
        ["cancel", "IN_PROGRESS", "CANCELLED"],
        ["cancel", "PAUSED", "CANCELLED"],
    ];
    // Repeating an action that already took effect
    const idempotent: Array<[InterviewAction, InterviewState]> = [
        ["start", "IN_PROGRESS"],
        ["pause", "PAUSED"],
        ["resume", "IN_PROGRESS"],
        ["end", "COMPLETED"],
        ["cancel", "CANCELLED"],
    ];

    test.each(legal)("%s from %s moves to %s", (action, from, to) => {
        expect(planTransition(from, action)).toEqual({ ok: true, to, noop: false });
    });

    test.each(idempotent)("%s while already %s is a no-op", (action, state) => {
        expect(planTransition(state, action)).toEqual({ ok: true, to: state, noop: true });
    });

    test("every other combination is rejected", () => {
        const allowed = new Set([...legal.map(([a, f]) => `${a}:${f}`), ...idempotent.map(([a, s]) => `${a}:${s}`)]);
        for (const action of ACTIONS) {
            for (const state of STATES) {
                if (allowed.has(`${action}:${state}`)) continue;
                const result = planTransition(state, action);
                expect(result.ok).toBe(false);
                if (!result.ok) expect(result.code).toBe("INVALID_TRANSITION");
            }
        }
    });

    test("a completed or cancelled interview can never be restarted or resumed", () => {
        for (const state of ["COMPLETED", "CANCELLED"] as const) {
            expect(planTransition(state, "start").ok).toBe(false);
            expect(planTransition(state, "resume").ok).toBe(false);
            expect(planTransition(state, "pause").ok).toBe(false);
        }
        expect(planTransition("COMPLETED", "cancel").ok).toBe(false);
        expect(planTransition("CANCELLED", "end").ok).toBe(false);
    });

    test("legacy PENDING behaves as CREATED", () => {
        expect(planTransition("PENDING", "start")).toEqual({ ok: true, to: "IN_PROGRESS", noop: false });
    });

    test("an unconfigured interview cannot do anything", () => {
        for (const action of ACTIONS) {
            const r = planTransition("Pre", action);
            expect(r.ok).toBe(false);
            if (!r.ok) expect(r.code).toBe("NOT_CONFIGURED");
        }
    });
});

describe("interview clock", () => {
    const t0 = new Date("2026-11-29T10:00:00.000Z");
    const at = (s: number) => new Date(t0.getTime() + s * 1000);

    test("counts running time from resumedAt", () => {
        expect(currentElapsedSeconds({ elapsedSeconds: 0, resumedAt: t0 }, at(90))).toBe(90);
        expect(currentElapsedSeconds({ elapsedSeconds: 120, resumedAt: t0 }, at(30))).toBe(150);
    });

    test("does not count time while paused (resumedAt is null)", () => {
        expect(currentElapsedSeconds({ elapsedSeconds: 120, resumedAt: null }, at(100000))).toBe(120);
    });

    test("never goes backwards if the clock is skewed", () => {
        expect(currentElapsedSeconds({ elapsedSeconds: 10, resumedAt: at(50) }, at(0))).toBe(10);
    });

    test("buildTimer reports remaining time, time-up and running flag", () => {
        const running = buildTimer(30, { elapsedSeconds: 0, resumedAt: t0 }, at(600));
        expect(running).toMatchObject({ durationSeconds: 1800, elapsedSeconds: 600, remainingSeconds: 1200, timeUp: false, running: true });
        const over = buildTimer(15, { elapsedSeconds: 1000, resumedAt: null }, at(0));
        expect(over).toMatchObject({ remainingSeconds: 0, timeUp: true, running: false });
    });
});

describe("evaluateCompletion", () => {
    const base = { plannedQuestionCount: 6, durationSeconds: 1800 }; // 300s per question, threshold 120s

    test("keeps going while there is time", () => {
        expect(evaluateCompletion({ ...base, answeredCount: 3, elapsedSeconds: 900 })).toEqual({ complete: false, reason: null });
    });

    test("is not limited to the planned number of questions", () => {
        // The plan said 6 questions but plenty of time is left, so the interview continues.
        expect(evaluateCompletion({ ...base, answeredCount: 6, elapsedSeconds: 600 }).complete).toBe(false);
        expect(evaluateCompletion({ ...base, answeredCount: 11, elapsedSeconds: 600 }).complete).toBe(false);
    });

    test("completes when too little time remains for another question", () => {
        expect(evaluateCompletion({ ...base, answeredCount: 4, elapsedSeconds: 1700 })).toEqual({ complete: true, reason: "TIME" });
        expect(evaluateCompletion({ ...base, answeredCount: 2, elapsedSeconds: 1800 }).reason).toBe("TIME");
    });

    test("stops at a hard cap of twice the plan, never above the absolute cap", () => {
        expect(evaluateCompletion({ ...base, answeredCount: 12, elapsedSeconds: 10 })).toEqual({ complete: true, reason: "QUESTION_LIMIT" });
        const big = evaluateCompletion({ plannedQuestionCount: 40, durationSeconds: 36000, answeredCount: ABSOLUTE_MAX_QUESTIONS, elapsedSeconds: 0 });
        expect(big.reason).toBe("QUESTION_LIMIT");
    });

    test("wrap-up hint appears when roughly one question of time is left", () => {
        expect(isWrapUpNear({ ...base, answeredCount: 3, elapsedSeconds: 600 })).toBe(false);
        expect(isWrapUpNear({ ...base, answeredCount: 5, elapsedSeconds: 1400 })).toBe(true);
    });
});
