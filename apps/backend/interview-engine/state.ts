import type { InterviewState } from "./types";

export type InterviewAction = "start" | "pause" | "resume" | "end" | "cancel";

/** Maps a stored status to a lifecycle state. "Pre" (not configured yet) has no state. */
export function normalizeStatus(raw: string): InterviewState | "UNCONFIGURED" {
    switch (raw) {
        case "CREATED":
        case "PENDING":
            return "CREATED";
        case "IN_PROGRESS":
        case "PAUSED":
        case "COMPLETED":
        case "CANCELLED":
            return raw;
        default:
            return "UNCONFIGURED";
    }
}

/** Stored statuses that normalize to the given state. Used for compare-and-set updates. */
export function storedStatusesFor(state: InterviewState): string[] {
    return state === "CREATED" ? ["CREATED", "PENDING"] : [state];
}

export type TransitionPlan =
    | { ok: true; to: InterviewState; noop: boolean }
    | { ok: false; code: "NOT_CONFIGURED" | "INVALID_TRANSITION"; message: string };

const TABLE: Record<InterviewAction, Partial<Record<InterviewState, InterviewState>>> = {
    start: { CREATED: "IN_PROGRESS" },
    pause: { IN_PROGRESS: "PAUSED" },
    resume: { PAUSED: "IN_PROGRESS" },
    end: { IN_PROGRESS: "COMPLETED", PAUSED: "COMPLETED" },
    cancel: { CREATED: "CANCELLED", IN_PROGRESS: "CANCELLED", PAUSED: "CANCELLED" },
};

/** Target state of each action. Repeating an action that already took effect is a no-op. */
const IDEMPOTENT_TARGET: Record<InterviewAction, InterviewState> = {
    start: "IN_PROGRESS",
    pause: "PAUSED",
    resume: "IN_PROGRESS",
    end: "COMPLETED",
    cancel: "CANCELLED",
};

export function planTransition(rawStatus: string, action: InterviewAction): TransitionPlan {
    const state = normalizeStatus(rawStatus);
    if (state === "UNCONFIGURED") {
        return { ok: false, code: "NOT_CONFIGURED", message: "This interview has not been configured yet." };
    }

    const to = TABLE[action][state];
    if (to) return { ok: true, to, noop: false };

    if (state === IDEMPOTENT_TARGET[action]) return { ok: true, to: state, noop: true };

    return {
        ok: false,
        code: "INVALID_TRANSITION",
        message: `Cannot ${action} an interview that is ${state.toLowerCase().replace("_", " ")}.`,
    };
}

// ---------------------------------------------------------------------------
// Interview clock
// ---------------------------------------------------------------------------

export interface ClockFields {
    elapsedSeconds: number;
    resumedAt: Date | null;
}

/** Active interview time. Paused time is not counted because resumedAt is null while paused. */
export function currentElapsedSeconds(clock: ClockFields, now: Date): number {
    if (!clock.resumedAt) return clock.elapsedSeconds;
    const running = Math.floor((now.getTime() - clock.resumedAt.getTime()) / 1000);
    return clock.elapsedSeconds + Math.max(0, running);
}

export interface TimerSnapshot {
    durationSeconds: number;
    elapsedSeconds: number;
    remainingSeconds: number;
    timeUp: boolean;
    running: boolean;
    serverTime: string;
}

export function buildTimer(durationMinutes: number, clock: ClockFields, now: Date): TimerSnapshot {
    const durationSeconds = durationMinutes * 60;
    const elapsedSeconds = currentElapsedSeconds(clock, now);
    return {
        durationSeconds,
        elapsedSeconds,
        remainingSeconds: Math.max(0, durationSeconds - elapsedSeconds),
        timeUp: elapsedSeconds >= durationSeconds,
        running: clock.resumedAt !== null,
        serverTime: now.toISOString(),
    };
}

// ---------------------------------------------------------------------------
// Completion rules
// ---------------------------------------------------------------------------

export const ABSOLUTE_MAX_QUESTIONS = 20;

export interface CompletionInput {
    answeredCount: number;
    /** Nominal number of questions from the interview plan. */
    plannedQuestionCount: number;
    durationSeconds: number;
    elapsedSeconds: number;
}

export type CompletionReason = "TIME" | "QUESTION_LIMIT";

export function averageSecondsPerQuestion(input: Pick<CompletionInput, "durationSeconds" | "plannedQuestionCount">): number {
    return input.durationSeconds / Math.max(1, input.plannedQuestionCount);
}

/**
 * The interview has no fixed question list. It ends when there is no time left for another
 * question, or when a hard safety cap on the number of questions is reached.
 */
export function evaluateCompletion(input: CompletionInput): { complete: boolean; reason: CompletionReason | null } {
    const hardCap = Math.min(ABSOLUTE_MAX_QUESTIONS, Math.max(2, input.plannedQuestionCount * 2));
    if (input.answeredCount >= hardCap) return { complete: true, reason: "QUESTION_LIMIT" };

    const remaining = input.durationSeconds - input.elapsedSeconds;
    const threshold = Math.max(45, Math.round(averageSecondsPerQuestion(input) * 0.4));
    if (remaining <= threshold) return { complete: true, reason: "TIME" };

    return { complete: false, reason: null };
}

/** True when the next question is likely the last one, so the model should ask something that fits. */
export function isWrapUpNear(input: CompletionInput): boolean {
    const remaining = input.durationSeconds - input.elapsedSeconds;
    return remaining <= averageSecondsPerQuestion(input) * 1.5;
}
