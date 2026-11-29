import type { StoredPlan } from "../interview-config/planning";

export const QUESTION_DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;
export type QuestionDifficulty = (typeof QUESTION_DIFFICULTIES)[number];

export const QUESTION_TYPES = ["OPENING", "FOLLOW_UP", "CLARIFICATION", "SIMPLIFICATION", "NEW_TOPIC"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** Question types the model may be asked for after the opening question. */
export const FOLLOW_UP_TYPES = ["FOLLOW_UP", "CLARIFICATION", "SIMPLIFICATION", "NEW_TOPIC"] as const;

/** Normalized interview lifecycle states. The legacy PENDING status is treated as CREATED. */
export type InterviewState = "CREATED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED" | "CANCELLED";

export interface EvaluationScores {
    relevance: number;
    correctness: number;
    completeness: number;
    explanationQuality: number;
}

export interface StoredEvaluation extends EvaluationScores {
    correctConcepts: string[];
    incorrectConcepts: string[];
    missingConcepts: string[];
    followUpNeeded: boolean;
    recommendedFollowUp: string | null;
    summary: string | null;
    model: string;
}

export interface QuestionRecord {
    id: string;
    sequence: number;
    question: string;
    topic: string;
    difficulty: QuestionDifficulty;
    questionType: QuestionType;
    expectedConcepts: string[];
    reason: string | null;
    answer: string | null;
    answeredAt: Date | null;
    createdAt: Date;
    /** JSON string: { speechMetrics?, expressionMetrics? }. Same shape the assessment endpoint reads. */
    feedback: string | null;
    evaluation: StoredEvaluation | null;
}

export interface EngineConfiguration {
    targetRole: string;
    experienceLevel: string;
    interviewType: string;
    /** EASY | MEDIUM | HARD | ADAPTIVE */
    difficulty: string;
    durationMinutes: number;
    technologies: string[];
    questionCount: number;
    plan: StoredPlan | null;
}

export interface EngineInterview {
    id: string;
    status: string;
    configuration: EngineConfiguration | null;
    githubMetaData: string | null;
    resumeMetaData: string | null;
    startedAt: Date | null;
    endedAt: Date | null;
    elapsedSeconds: number;
    resumedAt: Date | null;
    /** Engine questions only (legacy rows without a sequence are excluded), ordered by sequence. */
    questions: QuestionRecord[];
}

export interface NewQuestion {
    sequence: number;
    question: string;
    topic: string;
    difficulty: QuestionDifficulty;
    questionType: QuestionType;
    expectedConcepts: string[];
    reason: string | null;
}

export interface SpeechMetrics {
    durationSeconds: number;
    wordCount: number;
    wpm: number;
    hesitations: number;
}

export interface ExpressionMetrics {
    emotion: string;
    eyeContact: string;
    guidance: string;
}
