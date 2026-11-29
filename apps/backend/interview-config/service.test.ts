import { beforeEach, describe, expect, test } from "bun:test";
import type { GenerateJson } from "./planning";
import {
    configureInterview,
    type ConfigStore,
    type InterviewRecord,
    type SaveConfigurationArgs,
    type StoredConfiguration,
} from "./service";

const body = {
    targetRole: "FULL_STACK_DEVELOPER",
    experienceLevel: "INTERMEDIATE",
    interviewType: "MIXED_TECHNICAL",
    difficulty: "ADAPTIVE",
    durationMinutes: 30,
    technologies: ["react", "Node.js", "Spring Boot"],
};

const goodPlan = JSON.stringify({
    summary: "s",
    topics: [{ name: "React", rationale: "r" }],
    initialQuestions: [{ question: "Explain how React renders.", topic: "React", difficulty: "Easy" }],
    difficultyProgression: Array.from({ length: 6 }, (_, i) => ({ step: i + 1, topic: "React", difficulty: "Medium" })),
    followUpStrategy: "f",
});

function interview(overrides: Partial<InterviewRecord> = {}): InterviewRecord {
    return {
        id: "iv1",
        userId: null,
        status: "Pre",
        configurationId: null,
        githubMetaData: JSON.stringify([{ name: "my-repo", stars: 1, isContribution: false, language: "TypeScript" }]),
        resumeMetaData: null,
        savedQuestionCount: 0,
        ...overrides,
    };
}

class MemoryStore implements ConfigStore {
    saved: SaveConfigurationArgs[] = [];
    constructor(public record: InterviewRecord | null) {}
    async findInterview(id: string) {
        return this.record && this.record.id === id ? this.record : null;
    }
    async saveConfiguration(args: SaveConfigurationArgs): Promise<StoredConfiguration> {
        this.saved.push(args);
        return {
            id: args.existingConfigurationId ?? "cfg1",
            userId: args.userId,
            ...args.data,
            questionCount: args.questionCount,
            plan: args.plan,
            metadata: args.metadata,
            createdAt: new Date(0),
            updatedAt: new Date(0),
        };
    }
}

const aiOk: GenerateJson = async () => ({ text: goodPlan, model: "fake" });

let store: MemoryStore;
beforeEach(() => {
    store = new MemoryStore(interview());
});

describe("configureInterview", () => {
    test("returns 400 with field errors for an invalid body and does not call the AI", async () => {
        let called = false;
        const ai: GenerateJson = async () => {
            called = true;
            return { text: goodPlan, model: "x" };
        };
        const res = await configureInterview({ store, generateJson: ai }, "iv1", { ...body, durationMinutes: 25 });
        expect(res.status).toBe(400);
        expect((res.body as any).code).toBe("VALIDATION_ERROR");
        expect((res.body as any).errors[0].path).toBe("durationMinutes");
        expect(called).toBe(false);
        expect(store.saved).toHaveLength(0);
    });

    test("returns 404 for an unknown interview", async () => {
        const res = await configureInterview({ store, generateJson: aiOk }, "missing", body);
        expect(res.status).toBe(404);
        expect((res.body as any).code).toBe("INTERVIEW_NOT_FOUND");
    });

    test.each([["IN_PROGRESS"], ["COMPLETED"]])("returns 409 when interview status is %s", async (status) => {
        store.record = interview({ status });
        const res = await configureInterview({ store, generateJson: aiOk }, "iv1", body);
        expect(res.status).toBe(409);
        expect(store.saved).toHaveLength(0);
    });

    test("returns 409 when answers have already been saved", async () => {
        store.record = interview({ status: "PENDING", savedQuestionCount: 2 });
        const res = await configureInterview({ store, generateJson: aiOk }, "iv1", body);
        expect(res.status).toBe(409);
    });

    test("saves a normalized configuration with the generated plan", async () => {
        const res = await configureInterview({ store, generateJson: aiOk }, "iv1", body);
        expect(res.status).toBe(200);
        expect(store.saved).toHaveLength(1);
        const saved = store.saved[0]!;
        expect(saved.interviewId).toBe("iv1");
        expect(saved.existingConfigurationId).toBeNull();
        expect(saved.data.technologies).toEqual(["React", "Node.js", "Spring Boot"]);
        expect(saved.questionCount).toBe(6);
        expect(saved.plan.model).toBe("fake");
        expect(saved.metadata).toEqual({
            schemaVersion: 1,
            customTechnologies: ["Spring Boot"],
            plan: { model: "fake", generatedAt: saved.plan.generatedAt },
            profileContext: { repositoriesUsed: 1, resumeUsed: false },
        });
        const out = res.body as { interviewId: string; configuration: StoredConfiguration };
        expect(out.interviewId).toBe("iv1");
        expect(out.configuration.id).toBe("cfg1");
    });

    test("updates the existing configuration when reconfiguring a PENDING interview", async () => {
        store.record = interview({ status: "PENDING", configurationId: "cfg-existing" });
        const res = await configureInterview({ store, generateJson: aiOk }, "iv1", body);
        expect(res.status).toBe(200);
        expect(store.saved[0]?.existingConfigurationId).toBe("cfg-existing");
    });

    test("passes the interview's user through to the stored configuration", async () => {
        store.record = interview({ userId: "user-7" });
        await configureInterview({ store, generateJson: aiOk }, "iv1", body);
        expect(store.saved[0]?.userId).toBe("user-7");
    });

    test("returns 502 and persists nothing when plan generation fails", async () => {
        const ai: GenerateJson = async () => ({ text: "garbage", model: "x" });
        const res = await configureInterview({ store, generateJson: ai }, "iv1", body);
        expect(res.status).toBe(502);
        expect((res.body as any).code).toBe("PLAN_GENERATION_FAILED");
        expect(store.saved).toHaveLength(0);
    });

    test("returns a generic 500 without leaking internal error text", async () => {
        store.saveConfiguration = async () => {
            throw new Error("connection string postgres://user:secret@host");
        };
        const res = await configureInterview({ store, generateJson: aiOk }, "iv1", body);
        expect(res.status).toBe(500);
        expect(JSON.stringify(res.body)).not.toContain("secret");
    });
});
