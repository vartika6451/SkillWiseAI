import { describe, expect, test } from "bun:test";
import {
    classifyAnswer,
    clampDifficulty,
    decideNextQuestion,
    difficultyBounds,
    suggestTopics,
    summarizeCoverage,
    summarizePerformance,
    type AnswerQuality,
    type Turn,
} from "./difficulty";
import type { QuestionDifficulty, QuestionType } from "./types";

const turn = (
    quality: AnswerQuality,
    over: Partial<{ topic: string; difficulty: QuestionDifficulty; questionType: QuestionType }> = {},
): Turn => ({ topic: "Authentication", difficulty: "MEDIUM", questionType: "FOLLOW_UP", quality, ...over });

describe("classifyAnswer", () => {
    test("strong needs high correctness, completeness and explanation", () => {
        expect(classifyAnswer({ relevance: 95, correctness: 90, completeness: 80, explanationQuality: 75 })).toBe("STRONG");
        expect(classifyAnswer({ relevance: 95, correctness: 90, completeness: 60, explanationQuality: 75 })).toBe("PARTIAL");
        expect(classifyAnswer({ relevance: 95, correctness: 90, completeness: 80, explanationQuality: 50 })).toBe("PARTIAL");
    });

    test("partially correct answers are PARTIAL", () => {
        expect(classifyAnswer({ relevance: 80, correctness: 60, completeness: 50, explanationQuality: 60 })).toBe("PARTIAL");
        expect(classifyAnswer({ relevance: 80, correctness: 50, completeness: 20, explanationQuality: 40 })).toBe("PARTIAL");
    });

    test("incorrect answers are WEAK and answers that miss the question are OFF_TOPIC", () => {
        expect(classifyAnswer({ relevance: 70, correctness: 30, completeness: 20, explanationQuality: 30 })).toBe("WEAK");
        expect(classifyAnswer({ relevance: 10, correctness: 90, completeness: 90, explanationQuality: 90 })).toBe("OFF_TOPIC");
    });
});

describe("difficulty bounds", () => {
    test("each configured difficulty limits the range", () => {
        expect(difficultyBounds("EASY")).toEqual({ min: "EASY", max: "MEDIUM" });
        expect(difficultyBounds("HARD")).toEqual({ min: "MEDIUM", max: "HARD" });
        expect(difficultyBounds("MEDIUM")).toEqual({ min: "EASY", max: "HARD" });
        expect(difficultyBounds("ADAPTIVE")).toEqual({ min: "EASY", max: "HARD" });
    });

    test("clampDifficulty pulls values inside the range", () => {
        expect(clampDifficulty("HARD", difficultyBounds("EASY"))).toBe("MEDIUM");
        expect(clampDifficulty("EASY", difficultyBounds("HARD"))).toBe("MEDIUM");
    });
});

describe("decideNextQuestion", () => {
    test("strong answer: go deeper with a harder follow-up", () => {
        const d = decideNextQuestion([turn("STRONG", { difficulty: "EASY" })], "ADAPTIVE");
        expect(d).toMatchObject({ targetDifficulty: "MEDIUM", questionType: "FOLLOW_UP", switchTopic: false, reasonCode: "STRONG_ANSWER" });
    });

    test("partial answer: clarify at the same difficulty", () => {
        const d = decideNextQuestion([turn("PARTIAL")], "ADAPTIVE");
        expect(d).toMatchObject({ targetDifficulty: "MEDIUM", questionType: "CLARIFICATION", switchTopic: false });
    });

    test("incorrect answer: simpler conceptual follow-up", () => {
        const d = decideNextQuestion([turn("WEAK")], "ADAPTIVE");
        expect(d).toMatchObject({ targetDifficulty: "EASY", questionType: "SIMPLIFICATION", switchTopic: false });
    });

    test("off-topic answer: rephrase at the same difficulty", () => {
        const d = decideNextQuestion([turn("OFF_TOPIC")], "ADAPTIVE");
        expect(d).toMatchObject({ targetDifficulty: "MEDIUM", questionType: "CLARIFICATION" });
    });

    test("difficulty never leaves the configured range", () => {
        expect(decideNextQuestion([turn("STRONG", { difficulty: "MEDIUM" })], "EASY").targetDifficulty).toBe("MEDIUM");
        expect(decideNextQuestion([turn("WEAK", { difficulty: "MEDIUM" })], "HARD").targetDifficulty).toBe("MEDIUM");
        expect(decideNextQuestion([turn("WEAK", { difficulty: "EASY" })], "ADAPTIVE").targetDifficulty).toBe("EASY");
    });

    test("consistent struggling lowers difficulty and moves to another topic", () => {
        const d = decideNextQuestion(
            [turn("WEAK", { topic: "A" }), turn("WEAK", { topic: "B" }), turn("OFF_TOPIC", { topic: "C", difficulty: "MEDIUM" })],
            "ADAPTIVE",
        );
        expect(d).toMatchObject({ switchTopic: true, questionType: "NEW_TOPIC", reasonCode: "CANDIDATE_STRUGGLING", targetDifficulty: "EASY" });
    });

    test("two weak answers alone do not trigger a topic switch", () => {
        const d = decideNextQuestion([turn("WEAK", { topic: "A" }), turn("WEAK", { topic: "B" })], "ADAPTIVE");
        expect(d.switchTopic).toBe(false);
    });

    test("a topic is not tested more than three times", () => {
        const d = decideNextQuestion([turn("STRONG"), turn("STRONG"), turn("STRONG")], "ADAPTIVE");
        expect(d).toMatchObject({ switchTopic: true, questionType: "NEW_TOPIC", reasonCode: "TOPIC_DEPTH_REACHED" });
    });

    test("mastery at the highest difficulty moves on after two questions on the topic", () => {
        const d = decideNextQuestion([turn("STRONG", { difficulty: "MEDIUM" }), turn("STRONG", { difficulty: "HARD" })], "ADAPTIVE");
        expect(d).toMatchObject({ switchTopic: true, reasonCode: "TOPIC_MASTERED", targetDifficulty: "HARD" });
    });

    test("clarification is tried at most twice on one topic", () => {
        const d = decideNextQuestion(
            [turn("PARTIAL"), turn("PARTIAL", { questionType: "CLARIFICATION" }), turn("PARTIAL", { questionType: "CLARIFICATION" })],
            "ADAPTIVE",
        );
        // three turns on the topic also hits the depth cap; either reason must lead to a topic switch
        expect(d.switchTopic).toBe(true);
        const two = decideNextQuestion([turn("STRONG", { topic: "X" }), turn("PARTIAL", { questionType: "CLARIFICATION" }), turn("PARTIAL", { questionType: "CLARIFICATION" })], "ADAPTIVE");
        expect(two).toMatchObject({ switchTopic: true, reasonCode: "CLARIFICATION_LIMIT" });
    });

    test("a topic mentioned with different casing counts as the same topic", () => {
        const d = decideNextQuestion([turn("STRONG", { topic: "jwt" }), turn("STRONG", { topic: "JWT" }), turn("STRONG", { topic: " Jwt " })], "ADAPTIVE");
        expect(d.reasonCode).toBe("TOPIC_DEPTH_REACHED");
    });

    test("requires at least one turn", () => {
        expect(() => decideNextQuestion([], "ADAPTIVE")).toThrow();
    });
});

describe("summaries", () => {
    const s = (c: number) => ({ relevance: 80, correctness: c, completeness: 70, explanationQuality: 70 });

    test("performance with no answers", () => {
        expect(summarizePerformance([], [])).toMatchObject({ answered: 0, averages: null, trend: "INSUFFICIENT_DATA" });
    });

    test("averages, recent correctness and trend", () => {
        const improving = summarizePerformance([s(40), s(40), s(80), s(90)], []);
        expect(improving.averages?.correctness).toBe(63);
        expect(improving.recentCorrectness).toBe(70);
        expect(improving.trend).toBe("IMPROVING");
        expect(summarizePerformance([s(90), s(90), s(50), s(50)], []).trend).toBe("DECLINING");
        expect(summarizePerformance([s(70), s(70), s(72), s(70)], []).trend).toBe("STEADY");
        expect(summarizePerformance([s(70), s(70)], []).trend).toBe("INSUFFICIENT_DATA");
    });

    test("coverage groups topics case-insensitively", () => {
        const cov = summarizeCoverage([
            { topic: "JWT", correctness: 80 },
            { topic: "jwt", correctness: 60 },
            { topic: "Caching", correctness: null },
        ]);
        expect(cov).toEqual([
            { topic: "JWT", asked: 2, averageCorrectness: 70 },
            { topic: "Caching", asked: 1, averageCorrectness: null },
        ]);
    });

    test("suggested topics prefer topics not asked yet", () => {
        const cov = summarizeCoverage([{ topic: "Auth", correctness: 80 }, { topic: "Auth", correctness: 80 }, { topic: "APIs", correctness: 60 }]);
        expect(suggestTopics(["Auth", "APIs", "Databases", "Caching"], cov, 2)).toEqual(["Databases", "Caching"]);
    });
});
