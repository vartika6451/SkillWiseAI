import type { EvaluationScores, QuestionDifficulty, QuestionType } from "./types";
import { QUESTION_DIFFICULTIES } from "./types";

/**
 * Adaptive difficulty policy. This is deterministic code, not model output: the model
 * is told what kind of question to write, and the server enforces the result.
 *
 * Timing is deliberately not an input. Thinking pauses and slow speech never lower a score
 * or change the difficulty.
 */

export type AnswerQuality = "STRONG" | "PARTIAL" | "WEAK" | "OFF_TOPIC";

export const MAX_TURNS_PER_TOPIC = 3;
export const STRUGGLE_STREAK = 3;

export function classifyAnswer(scores: EvaluationScores): AnswerQuality {
    if (scores.relevance < 30) return "OFF_TOPIC";
    if (scores.correctness < 50) return "WEAK";
    if (scores.correctness >= 80 && scores.completeness >= 70 && scores.explanationQuality >= 70) return "STRONG";
    return "PARTIAL";
}

export interface DifficultyBounds {
    min: QuestionDifficulty;
    max: QuestionDifficulty;
}

/** Difficulty range allowed by the configured difficulty. Adaptive uses the full range. */
export function difficultyBounds(configured: string): DifficultyBounds {
    switch (configured) {
        case "EASY":
            return { min: "EASY", max: "MEDIUM" };
        case "HARD":
            return { min: "MEDIUM", max: "HARD" };
        case "MEDIUM":
        case "ADAPTIVE":
        default:
            return { min: "EASY", max: "HARD" };
    }
}

const ORDER = QUESTION_DIFFICULTIES;

function rank(d: QuestionDifficulty): number {
    return ORDER.indexOf(d);
}

export function clampDifficulty(d: QuestionDifficulty, bounds: DifficultyBounds): QuestionDifficulty {
    const r = Math.min(rank(bounds.max), Math.max(rank(bounds.min), rank(d)));
    return ORDER[r] as QuestionDifficulty;
}

function step(d: QuestionDifficulty, delta: -1 | 0 | 1, bounds: DifficultyBounds): QuestionDifficulty {
    return clampDifficulty(ORDER[Math.min(ORDER.length - 1, Math.max(0, rank(d) + delta))] as QuestionDifficulty, bounds);
}

/** One answered and evaluated question. The last turn in a list is the one just answered. */
export interface Turn {
    topic: string;
    difficulty: QuestionDifficulty;
    questionType: QuestionType;
    quality: AnswerQuality;
}

export type DirectiveReason =
    | "STRONG_ANSWER"
    | "PARTIAL_ANSWER"
    | "WEAK_ANSWER"
    | "OFF_TOPIC_ANSWER"
    | "CANDIDATE_STRUGGLING"
    | "TOPIC_MASTERED"
    | "TOPIC_DEPTH_REACHED"
    | "CLARIFICATION_LIMIT";

export type DirectiveQuestionType = Exclude<QuestionType, "OPENING">;

export interface NextQuestionDirective {
    quality: AnswerQuality;
    targetDifficulty: QuestionDifficulty;
    questionType: DirectiveQuestionType;
    /** True when the next question must be about a different topic. */
    switchTopic: boolean;
    currentTopic: string;
    reasonCode: DirectiveReason;
    instruction: string;
}

const sameTopic = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function trailing<T>(items: T[], predicate: (item: T) => boolean): number {
    let n = 0;
    for (let i = items.length - 1; i >= 0 && predicate(items[i] as T); i--) n++;
    return n;
}

export function decideNextQuestion(turns: Turn[], configuredDifficulty: string): NextQuestionDirective {
    const current = turns[turns.length - 1];
    if (!current) throw new Error("decideNextQuestion needs at least one answered turn");

    const bounds = difficultyBounds(configuredDifficulty);
    const from = clampDifficulty(current.difficulty, bounds);
    const topicTurns = turns.filter((t) => sameTopic(t.topic, current.topic)).length;
    const weakStreak = trailing(turns, (t) => t.quality === "WEAK" || t.quality === "OFF_TOPIC");
    const clarificationsOnTopic = trailing(
        turns,
        (t) => sameTopic(t.topic, current.topic) && t.questionType === "CLARIFICATION",
    );

    let targetDifficulty: QuestionDifficulty;
    let questionType: DirectiveQuestionType;
    let reasonCode: DirectiveReason;
    let instruction: string;
    let switchTopic = false;

    switch (current.quality) {
        case "STRONG":
            targetDifficulty = step(from, 1, bounds);
            questionType = "FOLLOW_UP";
            reasonCode = "STRONG_ANSWER";
            instruction = "The candidate answered correctly and in depth. Go deeper on the same topic at a higher difficulty (implementation detail, edge cases or trade-offs).";
            break;
        case "PARTIAL":
            targetDifficulty = from;
            questionType = "CLARIFICATION";
            reasonCode = "PARTIAL_ANSWER";
            instruction = "The answer was partly correct. Ask a clarification question aimed at the missing or unclear concepts, at the same difficulty.";
            break;
        case "OFF_TOPIC":
            targetDifficulty = from;
            questionType = "CLARIFICATION";
            reasonCode = "OFF_TOPIC_ANSWER";
            instruction = "The answer did not address the question. Rephrase or narrow the question so it is easier to understand, at the same difficulty.";
            break;
        case "WEAK":
        default:
            targetDifficulty = step(from, -1, bounds);
            questionType = "SIMPLIFICATION";
            reasonCode = "WEAK_ANSWER";
            instruction = "The answer was incorrect. Ask a simpler, more conceptual follow-up on the underlying idea. Do not give away the answer.";
            break;
    }

    // Overrides that move on to a different topic so the same concept is not tested repeatedly.
    if (weakStreak >= STRUGGLE_STREAK) {
        switchTopic = true;
        questionType = "NEW_TOPIC";
        reasonCode = "CANDIDATE_STRUGGLING";
        targetDifficulty = step(from, -1, bounds);
        instruction = "The candidate has struggled on several questions in a row. Move to a different topic from the plan and ask an approachable question at a lower difficulty.";
    } else if (current.quality === "STRONG" && from === bounds.max && topicTurns >= 2) {
        switchTopic = true;
        questionType = "NEW_TOPIC";
        reasonCode = "TOPIC_MASTERED";
        targetDifficulty = bounds.max;
        instruction = "The candidate has shown strong command of this topic at the highest difficulty. Move to a different topic from the plan.";
    } else if (topicTurns >= MAX_TURNS_PER_TOPIC) {
        switchTopic = true;
        questionType = "NEW_TOPIC";
        reasonCode = "TOPIC_DEPTH_REACHED";
        instruction = "This topic has been covered enough. Move to a different topic from the plan.";
    } else if ((current.quality === "PARTIAL" || current.quality === "OFF_TOPIC") && clarificationsOnTopic >= 2) {
        switchTopic = true;
        questionType = "NEW_TOPIC";
        reasonCode = "CLARIFICATION_LIMIT";
        instruction = "Clarification has been tried twice on this topic. Move to a different topic from the plan.";
    }

    return {
        quality: current.quality,
        targetDifficulty,
        questionType,
        switchTopic,
        currentTopic: current.topic,
        reasonCode,
        instruction,
    };
}

// ---------------------------------------------------------------------------
// Performance and coverage summaries (inputs to the prompt and the UI)
// ---------------------------------------------------------------------------

export interface PerformanceSummary {
    answered: number;
    averages: EvaluationScores | null;
    recentCorrectness: number | null;
    trend: "IMPROVING" | "DECLINING" | "STEADY" | "INSUFFICIENT_DATA";
    weakStreak: number;
}

const avg = (xs: number[]) => (xs.length === 0 ? 0 : Math.round(xs.reduce((a, b) => a + b, 0) / xs.length));

export function summarizePerformance(scores: EvaluationScores[], turns: Turn[]): PerformanceSummary {
    const weakStreak = trailing(turns, (t) => t.quality === "WEAK" || t.quality === "OFF_TOPIC");
    if (scores.length === 0) {
        return { answered: 0, averages: null, recentCorrectness: null, trend: "INSUFFICIENT_DATA", weakStreak };
    }

    const averages: EvaluationScores = {
        relevance: avg(scores.map((s) => s.relevance)),
        correctness: avg(scores.map((s) => s.correctness)),
        completeness: avg(scores.map((s) => s.completeness)),
        explanationQuality: avg(scores.map((s) => s.explanationQuality)),
    };
    const recentCorrectness = avg(scores.slice(-3).map((s) => s.correctness));

    let trend: PerformanceSummary["trend"] = "INSUFFICIENT_DATA";
    if (scores.length >= 4) {
        const last = avg(scores.slice(-2).map((s) => s.correctness));
        const before = avg(scores.slice(-4, -2).map((s) => s.correctness));
        trend = last - before >= 10 ? "IMPROVING" : before - last >= 10 ? "DECLINING" : "STEADY";
    }

    return { answered: scores.length, averages, recentCorrectness, trend, weakStreak };
}

export interface TopicCoverage {
    topic: string;
    asked: number;
    averageCorrectness: number | null;
}

/** Topics asked so far, grouped case-insensitively, keeping the first spelling seen. */
export function summarizeCoverage(items: Array<{ topic: string; correctness: number | null }>): TopicCoverage[] {
    const groups = new Map<string, { topic: string; asked: number; scores: number[] }>();
    for (const item of items) {
        const key = item.topic.trim().toLowerCase();
        const group = groups.get(key) ?? { topic: item.topic.trim(), asked: 0, scores: [] };
        group.asked += 1;
        if (item.correctness !== null) group.scores.push(item.correctness);
        groups.set(key, group);
    }
    return [...groups.values()].map((g) => ({
        topic: g.topic,
        asked: g.asked,
        averageCorrectness: g.scores.length > 0 ? avg(g.scores) : null,
    }));
}

/** Plan topics that have not been asked yet, then the least covered ones. */
export function suggestTopics(planTopics: string[], coverage: TopicCoverage[], limit = 4): string[] {
    const askedCount = (topic: string) =>
        coverage.find((c) => c.topic.trim().toLowerCase() === topic.trim().toLowerCase())?.asked ?? 0;
    return [...planTopics].sort((a, b) => askedCount(a) - askedCount(b)).slice(0, limit);
}
