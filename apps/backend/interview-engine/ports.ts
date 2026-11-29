import type { EngineInterview, NewQuestion, StoredEvaluation } from "./types";

export interface TransitionPatch {
    status: string;
    startedAt?: Date;
    endedAt?: Date;
    elapsedSeconds?: number;
    resumedAt?: Date | null;
}

/**
 * Persistence port for the interview engine. Every write is conditional or idempotent so
 * duplicate and concurrent requests cannot corrupt interview state.
 * The Prisma implementation is in prisma-store.ts.
 */
export interface EngineStore {
    /** Interview with its configuration and engine questions (ordered by sequence, with evaluations). */
    loadInterview(id: string): Promise<EngineInterview | null>;

    /** Compare-and-set: applies the patch only if the current status is in `from`. Returns whether it applied. */
    transition(id: string, from: string[], patch: TransitionPatch): Promise<boolean>;

    /** Compare-and-set start that also creates the opening question, atomically. */
    startWithOpening(id: string, from: string[], patch: TransitionPatch, opening: NewQuestion): Promise<boolean>;

    /** Stores the answer only if the question is still unanswered. Returns true when this call stored it. */
    claimAnswer(questionId: string, answer: string, answeredAt: Date): Promise<boolean>;

    /** Stores the evaluation (once per question) and the feedback JSON on the question. */
    saveEvaluation(args: { questionId: string; evaluation: StoredEvaluation; feedback: string | null }): Promise<void>;

    /** Creates the next question. Returns "EXISTS" if that sequence number is already taken. */
    appendQuestion(interviewId: string, question: NewQuestion): Promise<"CREATED" | "EXISTS">;
}
