import { describe, expect, test } from "bun:test";
import type { NextQuestionDirective } from "./difficulty";
import {
    EvaluationOutput,
    NextQuestionOutput,
    SubmitAnswerBody,
    checkNextQuestion,
    isDuplicateQuestion,
    parseImageDataUrl,
    parseModelJson,
} from "./schema";

const goodNext = {
    nextQuestion: "How would you implement authentication using JWT in a Node.js application?",
    topic: "JWT",
    difficulty: "Medium",
    questionType: "follow up",
    reason: "Candidate defined authentication but did not explain token handling.",
    expectedConcepts: ["Signature verification", "Expiration", "Secret key"],
};

const directive: NextQuestionDirective = {
    quality: "STRONG",
    targetDifficulty: "HARD",
    questionType: "FOLLOW_UP",
    switchTopic: false,
    currentTopic: "Authentication",
    reasonCode: "STRONG_ANSWER",
    instruction: "x",
};

describe("SubmitAnswerBody", () => {
    test("accepts a minimal body and trims the answer", () => {
        const r = SubmitAnswerBody.safeParse({ questionId: "q1", answer: "  hello  " });
        expect(r.success).toBe(true);
        if (r.success) expect(r.data.answer).toBe("hello");
    });

    test("rejects empty, missing and oversized answers", () => {
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "   " }).success).toBe(false);
        expect(SubmitAnswerBody.safeParse({ answer: "x" }).success).toBe(false);
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x".repeat(8001) }).success).toBe(false);
    });

    test("rejects unknown fields so state cannot be injected", () => {
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x", status: "COMPLETED" }).success).toBe(false);
    });

    test("validates speech metrics and image data URLs", () => {
        const speech = { durationSeconds: 12, wordCount: 30, wpm: 150, hesitations: 2 };
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x", speechMetrics: speech }).success).toBe(true);
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x", speechMetrics: { ...speech, wpm: -1 } }).success).toBe(false);
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x", image: "data:image/jpeg;base64,AAAA" }).success).toBe(true);
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x", image: "data:text/html;base64,AAAA" }).success).toBe(false);
        expect(SubmitAnswerBody.safeParse({ questionId: "q1", answer: "x", image: "not-an-image" }).success).toBe(false);
    });

    test("parseImageDataUrl splits mime type and data", () => {
        expect(parseImageDataUrl("data:image/png;base64,QUJD")).toEqual({ mimeType: "image/png", data: "QUJD" });
        expect(parseImageDataUrl("nope")).toBeNull();
    });
});

describe("model output validation", () => {
    const goodEval = {
        relevance: 90.4,
        correctness: 85,
        completeness: 70,
        explanationQuality: 80,
        correctConcepts: ["Identity verification"],
        incorrectConcepts: [],
        missingConcepts: ["Token verification"],
        followUpNeeded: true,
        recommendedFollowUp: "Ask about JWT validation",
        summary: "Correct but shallow.",
    };

    test("accepts a valid evaluation and rounds scores", () => {
        const r = EvaluationOutput.safeParse(goodEval);
        expect(r.success).toBe(true);
        if (r.success) expect(r.data.relevance).toBe(90);
    });

    test("rejects out-of-range scores and missing fields", () => {
        expect(EvaluationOutput.safeParse({ ...goodEval, correctness: 101 }).success).toBe(false);
        expect(EvaluationOutput.safeParse({ ...goodEval, relevance: -1 }).success).toBe(false);
        const { missingConcepts, ...rest } = goodEval;
        void missingConcepts;
        expect(EvaluationOutput.safeParse(rest).success).toBe(false);
    });

    test("accepts the example next question, normalizing difficulty and type casing", () => {
        const r = NextQuestionOutput.safeParse(goodNext);
        expect(r.success).toBe(true);
        if (r.success) {
            expect(r.data.difficulty).toBe("MEDIUM");
            expect(r.data.questionType).toBe("FOLLOW_UP");
        }
    });

    test("rejects bad next questions", () => {
        expect(NextQuestionOutput.safeParse({ ...goodNext, difficulty: "IMPOSSIBLE" }).success).toBe(false);
        expect(NextQuestionOutput.safeParse({ ...goodNext, questionType: "OPENING" }).success).toBe(false);
        expect(NextQuestionOutput.safeParse({ ...goodNext, nextQuestion: "short" }).success).toBe(false);
        expect(NextQuestionOutput.safeParse({ ...goodNext, expectedConcepts: [] }).success).toBe(false);
        expect(NextQuestionOutput.safeParse({ ...goodNext, topic: "" }).success).toBe(false);
    });

    test("parseModelJson strips code fences and throws on garbage", () => {
        expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
        expect(() => parseModelJson("not json")).toThrow();
    });
});

describe("isDuplicateQuestion", () => {
    test("detects identical and lightly reworded questions", () => {
        const q = "What is the difference between authentication and authorization?";
        expect(isDuplicateQuestion(q, q)).toBe(true);
        expect(isDuplicateQuestion(q, "what is the difference between authentication and authorization")).toBe(true);
        expect(isDuplicateQuestion(q, "Can you explain the difference between authentication and authorization?")).toBe(true);
    });

    test("does not flag related but different questions", () => {
        expect(
            isDuplicateQuestion(
                "What is the difference between authentication and authorization?",
                "How would you implement authentication using JWT in a Node.js application?",
            ),
        ).toBe(false);
        expect(isDuplicateQuestion("How does JWT signature verification work?", "How would you handle refresh token rotation?")).toBe(false);
    });
});

describe("checkNextQuestion", () => {
    const parsed = NextQuestionOutput.parse(goodNext);

    test("the server decides difficulty and type, not the model", () => {
        const r = checkNextQuestion(parsed, { directive, previousQuestions: [] });
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.value.difficulty).toBe("HARD");
            expect(r.value.questionType).toBe("FOLLOW_UP");
            expect(r.value.expectedConcepts).toEqual(["Signature verification", "Expiration", "Secret key"]);
        }
    });

    test("rejects a repeated question", () => {
        const r = checkNextQuestion(parsed, {
            directive,
            previousQuestions: ["How would you implement authentication using JWT in a Node.js application?"],
        });
        expect(r).toEqual({ ok: false, error: "The question repeats an earlier question" });
    });

    test("rejects staying on the topic when a switch is required", () => {
        const sw = { ...directive, switchTopic: true, questionType: "NEW_TOPIC" as const, currentTopic: "jwt" };
        const r = checkNextQuestion(parsed, { directive: sw, previousQuestions: [] });
        expect(r.ok).toBe(false);
        const ok = checkNextQuestion({ ...parsed, topic: "Caching" }, { directive: sw, previousQuestions: [] });
        expect(ok.ok).toBe(true);
    });
});
