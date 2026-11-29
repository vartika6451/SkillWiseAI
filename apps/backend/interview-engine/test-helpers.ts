import type { StoredPlan } from "../interview-config/planning";
import type { GenerateJson, GenerateOptions } from "../interview-config/planning";
import type { EngineStore, TransitionPatch } from "./ports";
import type { EngineInterview, NewQuestion, QuestionRecord, StoredEvaluation } from "./types";

/** Shared fakes for engine tests. Not used in production code. */

export const PLAN: StoredPlan = {
    summary: "A backend interview focused on authentication, APIs and databases.",
    topics: [
        { name: "Authentication", rationale: "core" },
        { name: "APIs", rationale: "core" },
        { name: "Databases", rationale: "core" },
        { name: "Caching", rationale: "extra" },
    ],
    initialQuestions: [
        { question: "What is the difference between authentication and authorization?", topic: "Authentication", difficulty: "Easy" },
    ],
    difficultyProgression: Array.from({ length: 6 }, (_, i) => ({ step: i + 1, topic: "Authentication", difficulty: "Medium" as const })),
    followUpStrategy: "Probe vague answers once, then move on.",
    questionCount: 6,
    estimatedMinutesPerQuestion: 5,
    generatedAt: "2026-11-29T09:00:00.000Z",
    model: "fake",
};

export function newInterview(overrides: Partial<EngineInterview> = {}): EngineInterview {
    return {
        id: "iv1",
        status: "CREATED",
        configuration: {
            targetRole: "BACKEND_DEVELOPER",
            experienceLevel: "INTERMEDIATE",
            interviewType: "BACKEND_DEVELOPMENT",
            difficulty: "ADAPTIVE",
            durationMinutes: 30,
            technologies: ["Node.js", "PostgreSQL"],
            questionCount: 6,
            plan: PLAN,
        },
        githubMetaData: null,
        resumeMetaData: null,
        startedAt: null,
        endedAt: null,
        elapsedSeconds: 0,
        resumedAt: null,
        questions: [],
        ...overrides,
    };
}

/** In-memory EngineStore whose conditional writes behave like the database's. */
export class MemoryStore implements EngineStore {
    constructor(public interview: EngineInterview) {}
    appendCalls = 0;

    async loadInterview(id: string) {
        return id === this.interview.id ? structuredClone(this.interview) : null;
    }

    private apply(patch: TransitionPatch) {
        const i = this.interview;
        i.status = patch.status;
        if (patch.startedAt !== undefined) i.startedAt = patch.startedAt;
        if (patch.endedAt !== undefined) i.endedAt = patch.endedAt;
        if (patch.elapsedSeconds !== undefined) i.elapsedSeconds = patch.elapsedSeconds;
        if (patch.resumedAt !== undefined) i.resumedAt = patch.resumedAt;
    }

    async transition(id: string, from: string[], patch: TransitionPatch) {
        if (id !== this.interview.id || !from.includes(this.interview.status)) return false;
        this.apply(patch);
        return true;
    }

    private toRecord(q: NewQuestion): QuestionRecord {
        return { ...q, id: `q${q.sequence}`, answer: null, answeredAt: null, createdAt: new Date(), feedback: null, evaluation: null };
    }

    async startWithOpening(id: string, from: string[], patch: TransitionPatch, opening: NewQuestion) {
        if (!(await this.transition(id, from, patch))) return false;
        this.interview.questions.push(this.toRecord(opening));
        return true;
    }

    async claimAnswer(questionId: string, answer: string, answeredAt: Date) {
        const q = this.interview.questions.find((x) => x.id === questionId);
        if (!q || q.answer !== null) return false;
        q.answer = answer;
        q.answeredAt = answeredAt;
        return true;
    }

    async saveEvaluation({ questionId, evaluation, feedback }: { questionId: string; evaluation: StoredEvaluation; feedback: string | null }) {
        const q = this.interview.questions.find((x) => x.id === questionId);
        if (!q) throw new Error("question missing");
        if (!q.evaluation) q.evaluation = evaluation;
        if (feedback !== null) q.feedback = feedback;
    }

    async appendQuestion(_interviewId: string, question: NewQuestion) {
        this.appendCalls++;
        if (this.interview.questions.some((q) => q.sequence === question.sequence)) return "EXISTS" as const;
        this.interview.questions.push(this.toRecord(question));
        return "CREATED" as const;
    }
}

// --- Scripted AI ----------------------------------------------------------

export type ScriptItem = unknown | Error | (() => unknown);

export const EVAL_MARKER = "evaluating one answer from a mock interview";

export const evaluationJson = (c: Partial<{ relevance: number; correctness: number; completeness: number; explanationQuality: number }> = {}) => ({
    relevance: 90,
    correctness: 90,
    completeness: 80,
    explanationQuality: 80,
    correctConcepts: ["Identity verification", "Permission checks"],
    incorrectConcepts: [],
    missingConcepts: ["Token verification"],
    followUpNeeded: true,
    recommendedFollowUp: "Ask how identity is verified in practice",
    summary: "Accurate and concise.",
    visual: null,
    ...c,
});

export const STRONG = evaluationJson();
export const PARTIAL = evaluationJson({ correctness: 65, completeness: 50, explanationQuality: 60 });
export const WEAK = evaluationJson({ correctness: 20, completeness: 10, explanationQuality: 20 });

export const nextJson = (over: Record<string, unknown> = {}) => ({
    nextQuestion: "How would you implement authentication using JWT in a Node.js application?",
    topic: "JWT",
    difficulty: "MEDIUM",
    questionType: "FOLLOW_UP",
    reason: "Candidate explained authentication but not token verification.",
    expectedConcepts: ["Signature verification", "Expiration", "Secret key"],
    ...over,
});

/**
 * Fake model. Evaluation and next-question prompts are told apart by their text and each have
 * their own queue. An Error item is thrown; anything else is returned as JSON text (strings as is).
 */
export class ScriptedAi {
    evals: ScriptItem[] = [];
    nexts: ScriptItem[] = [];
    calls: Array<{ kind: "eval" | "next"; prompt: string; options?: GenerateOptions }> = [];
    onEval?: () => Promise<void>;

    get evalCalls() {
        return this.calls.filter((c) => c.kind === "eval").length;
    }
    get nextCalls() {
        return this.calls.filter((c) => c.kind === "next").length;
    }
    lastPrompt(kind: "eval" | "next") {
        return [...this.calls].reverse().find((c) => c.kind === kind)?.prompt ?? "";
    }

    generate: GenerateJson = async (prompt, options) => {
        const kind = prompt.includes(EVAL_MARKER) ? "eval" : "next";
        this.calls.push({ kind, prompt, options });
        if (kind === "eval" && this.onEval) await this.onEval();
        const queue = kind === "eval" ? this.evals : this.nexts;
        const item = queue.length > 1 ? queue.shift() : queue[0];
        if (item === undefined) throw new Error(`no scripted ${kind} response`);
        const value = typeof item === "function" ? (item as () => unknown)() : item;
        if (value instanceof Error) throw value;
        return { text: typeof value === "string" ? value : JSON.stringify(value), model: "fake-model" };
    };
}

export class Clock {
    constructor(public t = new Date("2026-11-29T10:00:00.000Z")) {}
    now = () => new Date(this.t);
    advance(seconds: number) {
        this.t = new Date(this.t.getTime() + seconds * 1000);
    }
}
