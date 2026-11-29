import { describe, expect, test } from "bun:test";
import {
    PlanGenerationError,
    buildPlanPrompt,
    buildProfileContext,
    generateInterviewPlan,
    type GenerateJson,
} from "./planning";
import type { InterviewConfigurationData } from "./schema";

const config: InterviewConfigurationData = {
    targetRole: "FULL_STACK_DEVELOPER",
    experienceLevel: "INTERMEDIATE",
    interviewType: "MIXED_TECHNICAL",
    difficulty: "ADAPTIVE",
    durationMinutes: 30, // 6 questions for MIXED_TECHNICAL
    technologies: ["React", "Node.js", "Spring Boot"],
    customTechnologies: ["Spring Boot"],
};

function validPlan(count = 6, difficulty = "Medium") {
    return {
        summary: "A balanced full stack interview.",
        topics: [{ name: "React state", rationale: "Core to the role" }],
        initialQuestions: [
            { question: "How do you decide where state lives in a React app?", topic: "React state", difficulty: "Easy" },
        ],
        difficultyProgression: Array.from({ length: count }, (_, i) => ({
            step: i + 1,
            topic: "React state",
            difficulty,
        })),
        followUpStrategy: "Probe vague answers once, then move on.",
    };
}

const fixedNow = () => new Date("2026-11-29T12:00:00.000Z");

function fakeAi(...texts: string[]): GenerateJson & { calls: string[] } {
    const calls: string[] = [];
    const fn = (async (prompt: string) => {
        calls.push(prompt);
        const text = texts[Math.min(calls.length - 1, texts.length - 1)];
        if (text === undefined) throw new Error("no response configured");
        return { text, model: "fake-model" };
    }) as GenerateJson & { calls: string[] };
    fn.calls = calls;
    return fn;
}

describe("buildProfileContext", () => {
    test("returns empty context for missing or malformed data", () => {
        expect(buildProfileContext(null, null)).toEqual({ repositories: [], resume: null });
        expect(buildProfileContext("not json", "{{")).toEqual({ repositories: [], resume: null });
        expect(buildProfileContext('"string"', "[1,2]")).toEqual({ repositories: [], resume: null });
    });

    test("condenses repositories: own first, then by stars, capped", () => {
        const repos = [
            { name: "forked", stars: 999, isContribution: true, language: "Go", description: null },
            { name: "small", stars: 1, isContribution: false, language: "TypeScript", description: "x" },
            { name: "big", stars: 50, isContribution: false, language: "Rust", description: "y".repeat(500) },
            ...Array.from({ length: 30 }, (_, i) => ({ name: `r${i}`, stars: 0, isContribution: false })),
            { stars: 5 }, // no name, dropped
        ];
        const ctx = buildProfileContext(JSON.stringify(repos), null);
        expect(ctx.repositories).toHaveLength(12);
        expect(ctx.repositories[0]?.name).toBe("big");
        expect(ctx.repositories[0]?.description?.length).toBe(140);
        expect(ctx.repositories.map((r) => r.name)).not.toContain("forked");
    });

    test("extracts resume summary, skills, projects and roles", () => {
        const resume = {
            summary: "Engineer",
            skills: ["React", "", 5, "Node.js"],
            projects: [{ name: "P1", technologies: ["TS"] }, { description: "no name" }],
            workExperience: [{ role: "SDE", company: "Acme" }, { role: "x" }],
        };
        const ctx = buildProfileContext(null, JSON.stringify(resume));
        expect(ctx.resume).toEqual({
            summary: "Engineer",
            skills: ["React", "Node.js"],
            projects: [{ name: "P1", technologies: ["TS"] }],
            roles: [{ role: "SDE", company: "Acme" }],
        });
    });
});

describe("buildPlanPrompt", () => {
    const base = { config, questionCount: 6, estimatedMinutesPerQuestion: 5 };

    test("includes configuration, count and technologies", () => {
        const prompt = buildPlanPrompt({ ...base, profile: { repositories: [], resume: null } });
        expect(prompt).toContain("Full Stack Developer");
        expect(prompt).toContain("Mixed Technical Interview");
        expect(prompt).toContain("exactly 6 questions");
        expect(prompt).toContain("Spring Boot");
    });

    test("tells the model not to invent facts when no profile exists", () => {
        const prompt = buildPlanPrompt({ ...base, profile: { repositories: [], resume: null } });
        expect(prompt).toContain("No GitHub or resume data is available");
    });

    test("includes profile data when available", () => {
        const prompt = buildPlanPrompt({
            ...base,
            profile: {
                repositories: [{ name: "my-repo", language: "TypeScript", description: null, stars: 3, isContribution: false }],
                resume: null,
            },
        });
        expect(prompt).toContain("my-repo");
        expect(prompt).toContain("Do not invent projects");
    });
});

describe("generateInterviewPlan", () => {
    const input = { config, profile: { repositories: [], resume: null } };

    test("returns a validated plan enriched with server-computed fields", async () => {
        const ai = fakeAi(JSON.stringify(validPlan()));
        const plan = await generateInterviewPlan(ai, input, fixedNow);
        expect(plan.questionCount).toBe(6);
        expect(plan.estimatedMinutesPerQuestion).toBe(5);
        expect(plan.generatedAt).toBe("2026-11-29T12:00:00.000Z");
        expect(plan.model).toBe("fake-model");
        expect(plan.difficultyProgression).toHaveLength(6);
        expect(ai.calls).toHaveLength(1);
    });

    test("accepts JSON wrapped in a markdown code fence", async () => {
        const plan = await generateInterviewPlan(fakeAi("```json\n" + JSON.stringify(validPlan()) + "\n```"), input, fixedNow);
        expect(plan.topics).toHaveLength(1);
    });

    test("retries once after invalid output", async () => {
        const ai = fakeAi("not json at all", JSON.stringify(validPlan()));
        const plan = await generateInterviewPlan(ai, input, fixedNow);
        expect(plan.questionCount).toBe(6);
        expect(ai.calls).toHaveLength(2);
    });

    test("retries once after a thrown error", async () => {
        let n = 0;
        const flaky: GenerateJson = async () => {
            if (n++ === 0) throw new Error("503");
            return { text: JSON.stringify(validPlan()), model: "m2" };
        };
        const plan = await generateInterviewPlan(flaky, input, fixedNow);
        expect(plan.model).toBe("m2");
    });

    test("rejects a progression of the wrong length", async () => {
        const ai = fakeAi(JSON.stringify(validPlan(4)));
        await expect(generateInterviewPlan(ai, input, fixedNow)).rejects.toBeInstanceOf(PlanGenerationError);
        expect(ai.calls).toHaveLength(2);
    });

    test("rejects out-of-order step numbers", async () => {
        const plan = validPlan();
        plan.difficultyProgression.reverse();
        await expect(generateInterviewPlan(fakeAi(JSON.stringify(plan)), input, fixedNow)).rejects.toBeInstanceOf(
            PlanGenerationError,
        );
    });

    test("enforces difficulty bounds for fixed difficulties", async () => {
        const hardInEasy = { ...input, config: { ...config, difficulty: "EASY" as const } };
        await expect(
            generateInterviewPlan(fakeAi(JSON.stringify(validPlan(6, "Hard"))), hardInEasy, fixedNow),
        ).rejects.toBeInstanceOf(PlanGenerationError);

        const easyInHard = { ...input, config: { ...config, difficulty: "HARD" as const } };
        await expect(
            generateInterviewPlan(fakeAi(JSON.stringify(validPlan(6, "Easy"))), easyInHard, fixedNow),
        ).rejects.toBeInstanceOf(PlanGenerationError);

        const okHard = { ...input, config: { ...config, difficulty: "HARD" as const } };
        await expect(
            generateInterviewPlan(fakeAi(JSON.stringify(validPlan(6, "Hard"))), okHard, fixedNow),
        ).resolves.toBeDefined();
    });

    test("fails with PlanGenerationError when the model always errors", async () => {
        const down: GenerateJson = async () => {
            throw new Error("quota exceeded");
        };
        await expect(generateInterviewPlan(down, input, fixedNow)).rejects.toBeInstanceOf(PlanGenerationError);
    });
});
