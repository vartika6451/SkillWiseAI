import z from "zod";
import type { NextQuestionDirective } from "./difficulty";
import { FOLLOW_UP_TYPES, QUESTION_DIFFICULTIES, type QuestionDifficulty, type QuestionType } from "./types";

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

const IMAGE_DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
export const MAX_IMAGE_CHARS = 1_500_000;
export const MAX_ANSWER_CHARS = 8000;

export const SubmitAnswerBody = z
    .object({
        questionId: z.string().min(1).max(64),
        answer: z.string().trim().min(1, "Answer cannot be empty").max(MAX_ANSWER_CHARS),
        speechMetrics: z
            .object({
                durationSeconds: z.number().min(0).max(36000),
                wordCount: z.number().int().min(0).max(100000),
                wpm: z.number().min(0).max(1000),
                hesitations: z.number().int().min(0).max(100000),
            })
            .optional(),
        /** Optional webcam snapshot as a data URL. */
        image: z.string().max(MAX_IMAGE_CHARS).regex(IMAGE_DATA_URL, "Image must be a base64 JPEG, PNG or WebP data URL").optional(),
    })
    .strict();

export type SubmitAnswerInput = z.infer<typeof SubmitAnswerBody>;

export function parseImageDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
    const m = IMAGE_DATA_URL.exec(dataUrl);
    return m ? { mimeType: m[1] as string, data: m[2] as string } : null;
}

export interface ValidationIssue {
    path: string;
    message: string;
}

export function toIssues(error: { issues: Array<{ path: PropertyKey[]; message: string }> }): ValidationIssue[] {
    return error.issues.map((i) => ({ path: i.path.map(String).join(".") || "body", message: i.message }));
}

// ---------------------------------------------------------------------------
// Model output: answer evaluation
// ---------------------------------------------------------------------------

const Score = z
    .number()
    .min(0)
    .max(100)
    .transform((n) => Math.round(n));
const ConceptList = z.array(z.string().trim().min(1).max(160)).max(10);

export const EvaluationOutput = z.object({
    relevance: Score,
    correctness: Score,
    completeness: Score,
    explanationQuality: Score,
    correctConcepts: ConceptList,
    incorrectConcepts: ConceptList,
    missingConcepts: ConceptList,
    followUpNeeded: z.boolean(),
    recommendedFollowUp: z.string().trim().max(400).nullable().optional(),
    summary: z.string().trim().max(500).nullable().optional(),
    /** Present only when a webcam snapshot was supplied. */
    visual: z
        .object({
            emotion: z.enum(["Confident", "Thinking", "Nervous", "Neutral", "Puzzled"]),
            eyeContact: z.enum(["Focused", "Distracted"]),
            guidance: z.string().trim().max(300),
        })
        .nullable()
        .optional(),
});

export type EvaluationOutputData = z.infer<typeof EvaluationOutput>;

// ---------------------------------------------------------------------------
// Model output: next question
// ---------------------------------------------------------------------------

/** Accepts "medium", "Medium" or "MEDIUM". */
const upperEnum = <T extends readonly [string, ...string[]]>(values: T) =>
    z
        .string()
        .transform((s) => s.trim().toUpperCase().replace(/[\s-]+/g, "_"))
        .pipe(z.enum(values));

export const NextQuestionOutput = z.object({
    nextQuestion: z.string().trim().min(10).max(700),
    topic: z.string().trim().min(1).max(80),
    difficulty: upperEnum(QUESTION_DIFFICULTIES),
    questionType: upperEnum(FOLLOW_UP_TYPES),
    reason: z.string().trim().min(1).max(400),
    expectedConcepts: z.array(z.string().trim().min(1).max(120)).min(1).max(8),
});

export type NextQuestionOutputData = z.infer<typeof NextQuestionOutput>;

export interface ValidatedNextQuestion {
    question: string;
    topic: string;
    difficulty: QuestionDifficulty;
    questionType: QuestionType;
    expectedConcepts: string[];
    reason: string;
}

// ---------------------------------------------------------------------------
// Duplicate detection
// ---------------------------------------------------------------------------

const STOP_WORDS = new Set([
    "a", "an", "the", "of", "to", "in", "on", "for", "and", "or", "is", "are", "was", "were", "be", "do", "does", "did",
    "you", "your", "how", "what", "why", "when", "would", "could", "can", "will", "that", "this", "it", "with", "as", "at", "by",
]);

function tokens(text: string): Set<string> {
    return new Set(
        text
            .toLowerCase()
            .replace(/[^a-z0-9+#.\s]/g, " ")
            .split(/\s+/)
            .map((t) => t.replace(/^\.+|\.+$/g, ""))
            .filter((t) => t.length > 1 && !STOP_WORDS.has(t)),
    );
}

/** True when two questions are the same or nearly the same (word overlap of 75% or more). */
export function isDuplicateQuestion(a: string, b: string): boolean {
    const ta = tokens(a);
    const tb = tokens(b);
    if (ta.size === 0 || tb.size === 0) return a.trim().toLowerCase() === b.trim().toLowerCase();
    let shared = 0;
    for (const t of ta) if (tb.has(t)) shared++;
    const union = ta.size + tb.size - shared;
    return shared / union >= 0.75;
}

export type NextQuestionCheck = { ok: true; value: ValidatedNextQuestion } | { ok: false; error: string };

/**
 * Validates a model-proposed question against the server's decision.
 * The server owns difficulty and question type, so those are set from the directive
 * rather than trusted from the model. A repeated question, or staying on the same topic
 * when the directive requires a switch, is rejected.
 */
export function checkNextQuestion(
    output: NextQuestionOutputData,
    context: { directive: NextQuestionDirective; previousQuestions: string[] },
): NextQuestionCheck {
    const { directive, previousQuestions } = context;

    if (previousQuestions.some((q) => isDuplicateQuestion(q, output.nextQuestion))) {
        return { ok: false, error: "The question repeats an earlier question" };
    }
    if (directive.switchTopic && output.topic.trim().toLowerCase() === directive.currentTopic.trim().toLowerCase()) {
        return { ok: false, error: `The question must move to a topic other than "${directive.currentTopic}"` };
    }

    return {
        ok: true,
        value: {
            question: output.nextQuestion,
            topic: output.topic,
            difficulty: directive.targetDifficulty,
            questionType: directive.questionType,
            expectedConcepts: output.expectedConcepts,
            reason: output.reason,
        },
    };
}

/** Strips a Markdown code fence and parses JSON. Throws SyntaxError on invalid JSON. */
export function parseModelJson(text: string): unknown {
    return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
}
