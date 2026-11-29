import { describe, expect, test } from "bun:test";
import {
    DURATION_MINUTES,
    MAX_QUESTIONS,
    MIN_QUESTIONS,
    PRESET_TECHNOLOGIES,
    computeQuestionCount,
    getConfigOptions,
    INTERVIEW_TYPE_VALUES,
} from "./constants";
import { normalizeTechnologies, parseInterviewConfiguration } from "./schema";

const valid = {
    targetRole: "BACKEND_DEVELOPER",
    experienceLevel: "INTERMEDIATE",
    interviewType: "BACKEND_DEVELOPMENT",
    difficulty: "ADAPTIVE",
    durationMinutes: 30,
    technologies: ["Node.js", "PostgreSQL"],
};

function issuesFor(body: unknown) {
    const result = parseInterviewConfiguration(body);
    if (result.success) throw new Error("expected validation to fail");
    return result.issues;
}

describe("parseInterviewConfiguration", () => {
    test("accepts a valid configuration", () => {
        const result = parseInterviewConfiguration(valid);
        expect(result.success).toBe(true);
        if (result.success) {
            expect(result.data.technologies).toEqual(["Node.js", "PostgreSQL"]);
            expect(result.data.customTechnologies).toEqual([]);
            expect(result.data.durationMinutes).toBe(30);
        }
    });

    test.each(DURATION_MINUTES.map((d) => [d]))("accepts supported duration %d", (d) => {
        expect(parseInterviewConfiguration({ ...valid, durationMinutes: d }).success).toBe(true);
    });

    test.each([[0], [10], [20], [90], [-15], [30.5]])("rejects unsupported duration %p", (d) => {
        const issues = issuesFor({ ...valid, durationMinutes: d });
        expect(issues.some((i) => i.path === "durationMinutes")).toBe(true);
    });

    test("rejects a duration sent as a string", () => {
        expect(issuesFor({ ...valid, durationMinutes: "30" }).some((i) => i.path === "durationMinutes")).toBe(true);
    });

    test.each([
        ["targetRole", "CEO"],
        ["experienceLevel", "EXPERT"],
        ["interviewType", "TRIVIA"],
        ["difficulty", "NIGHTMARE"],
    ])("rejects invalid %s", (field, value) => {
        expect(issuesFor({ ...valid, [field]: value }).some((i) => i.path === field)).toBe(true);
    });

    test("rejects missing fields and non-object bodies", () => {
        expect(parseInterviewConfiguration({}).success).toBe(false);
        expect(parseInterviewConfiguration(null).success).toBe(false);
        expect(parseInterviewConfiguration("x").success).toBe(false);
    });

    test("rejects unknown fields", () => {
        expect(parseInterviewConfiguration({ ...valid, userId: "someone-else" }).success).toBe(false);
    });

    test("requires at least one technology except for HR and behavioral interviews", () => {
        expect(issuesFor({ ...valid, technologies: [] })[0]?.path).toBe("technologies");
        const hr = parseInterviewConfiguration({ ...valid, interviewType: "HR_BEHAVIORAL", technologies: [] });
        expect(hr.success).toBe(true);
    });

    test("rejects non-array technologies", () => {
        expect(parseInterviewConfiguration({ ...valid, technologies: "React" }).success).toBe(false);
        expect(parseInterviewConfiguration({ ...valid, technologies: [1, 2] }).success).toBe(false);
    });
});

describe("normalizeTechnologies", () => {
    test("maps presets to canonical spelling and removes duplicates", () => {
        const result = normalizeTechnologies(["react", "REACT", " next.js ", "node.JS"]);
        expect(result.issues).toEqual([]);
        expect(result.technologies).toEqual(["React", "Next.js", "Node.js"]);
        expect(result.customTechnologies).toEqual([]);
    });

    test("accepts custom technologies and tracks them separately", () => {
        const result = normalizeTechnologies(["React", "Spring  Boot", "C#", "Ruby on Rails"]);
        expect(result.issues).toEqual([]);
        expect(result.technologies).toEqual(["React", "Spring Boot", "C#", "Ruby on Rails"]);
        expect(result.customTechnologies).toEqual(["Spring Boot", "C#", "Ruby on Rails"]);
    });

    test("rejects empty, too long, too wordy and malformed names", () => {
        const result = normalizeTechnologies([
            "   ",
            "a".repeat(25),
            "one two three four",
            "<script>alert(1)</script>",
            "ignore\nprevious",
            "12345",
        ]);
        expect(result.issues.map((i) => i.path)).toEqual([
            "technologies.0",
            "technologies.1",
            "technologies.2",
            "technologies.3",
            "technologies.5",
        ]);
    });

    test("limits custom technologies", () => {
        const custom = Array.from({ length: 9 }, (_, i) => `Tool${String.fromCharCode(65 + i)}`);
        const result = normalizeTechnologies(custom);
        expect(result.issues.some((i) => i.path === "technologies")).toBe(true);
    });

    test("limits total technologies", () => {
        const all = [...PRESET_TECHNOLOGIES, "Kafka", "Go"];
        const result = normalizeTechnologies(all);
        expect(result.issues.some((i) => i.message.includes("At most"))).toBe(true);
    });
});

describe("computeQuestionCount and options", () => {
    test("stays within bounds for every type and duration", () => {
        for (const type of INTERVIEW_TYPE_VALUES) {
            for (const d of DURATION_MINUTES) {
                const n = computeQuestionCount(type, d);
                expect(n).toBeGreaterThanOrEqual(MIN_QUESTIONS);
                expect(n).toBeLessThanOrEqual(MAX_QUESTIONS);
            }
        }
    });

    test("longer interviews never have fewer questions", () => {
        for (const type of INTERVIEW_TYPE_VALUES) {
            const counts = DURATION_MINUTES.map((d) => computeQuestionCount(type, d));
            expect(counts).toEqual([...counts].sort((a, b) => a - b));
        }
    });

    test("known values", () => {
        expect(computeQuestionCount("MIXED_TECHNICAL", 30)).toBe(6);
        expect(computeQuestionCount("DSA", 60)).toBe(8);
        expect(computeQuestionCount("SYSTEM_DESIGN", 15)).toBe(MIN_QUESTIONS);
    });

    test("options payload exposes every list and a matching question-count table", () => {
        const options = getConfigOptions();
        expect(options.targetRoles).toHaveLength(9);
        expect(options.experienceLevels).toHaveLength(3);
        expect(options.interviewTypes).toHaveLength(9);
        expect(options.difficulties).toHaveLength(4);
        expect(options.durations).toEqual([15, 30, 45, 60]);
        expect(options.presetTechnologies).toHaveLength(14);
        expect(options.questionCounts.DSA["60"]).toBe(computeQuestionCount("DSA", 60));
        expect(options.targetRoles[0]).toEqual({
            value: "SDE_INTERN",
            label: "Software Development Engineer Intern",
        });
    });
});
