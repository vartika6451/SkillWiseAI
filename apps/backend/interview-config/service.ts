import { computeQuestionCount } from "./constants";
import {
    PlanGenerationError,
    buildProfileContext,
    generateInterviewPlan,
    type GenerateJson,
    type StoredPlan,
} from "./planning";
import { parseInterviewConfiguration, type InterviewConfigurationData } from "./schema";

/** Interview statuses in which the configuration may still be changed. */
const CONFIGURABLE_STATUSES = ["Pre", "PENDING", "CREATED"];

export interface InterviewRecord {
    id: string;
    userId: string | null;
    status: string;
    configurationId: string | null;
    githubMetaData: string | null;
    resumeMetaData: string | null;
    /** Number of saved question/answer rows. */
    savedQuestionCount: number;
}

export interface ConfigurationMetadata {
    schemaVersion: 1;
    customTechnologies: string[];
    plan: { model: string; generatedAt: string };
    profileContext: { repositoriesUsed: number; resumeUsed: boolean };
}

export interface SaveConfigurationArgs {
    interviewId: string;
    /** When set, this configuration row is updated instead of creating a new one. */
    existingConfigurationId: string | null;
    userId: string | null;
    data: InterviewConfigurationData;
    questionCount: number;
    plan: StoredPlan;
    metadata: ConfigurationMetadata;
}

export interface StoredConfiguration {
    id: string;
    userId: string | null;
    targetRole: string;
    experienceLevel: string;
    interviewType: string;
    difficulty: string;
    durationMinutes: number;
    technologies: string[];
    questionCount: number;
    plan: unknown;
    metadata: unknown;
    createdAt: Date | string;
    updatedAt: Date | string;
}

/** Persistence port. The Prisma implementation lives in store.ts. */
export interface ConfigStore {
    findInterview(id: string): Promise<InterviewRecord | null>;
    /** Saves the configuration, links it to the interview and moves the interview to CREATED, atomically. */
    saveConfiguration(args: SaveConfigurationArgs): Promise<StoredConfiguration>;
}

export interface ConfigDeps {
    store: ConfigStore;
    generateJson: GenerateJson;
    now?: () => Date;
}

export interface HttpResult {
    status: number;
    body: unknown;
}

/**
 * Validates a configuration, generates the interview plan with the AI model and persists both.
 * Nothing is stored when plan generation fails, so a failed attempt can simply be retried.
 */
export async function configureInterview(deps: ConfigDeps, interviewId: string, rawBody: unknown): Promise<HttpResult> {
    const parsed = parseInterviewConfiguration(rawBody);
    if (!parsed.success) {
        return {
            status: 400,
            body: { code: "VALIDATION_ERROR", message: "Invalid interview configuration", errors: parsed.issues },
        };
    }
    const data = parsed.data;

    try {
        const interview = await deps.store.findInterview(interviewId);
        if (!interview) {
            return { status: 404, body: { code: "INTERVIEW_NOT_FOUND", message: "Interview not found" } };
        }

        if (!CONFIGURABLE_STATUSES.includes(interview.status) || interview.savedQuestionCount > 0) {
            return {
                status: 409,
                body: {
                    code: "INTERVIEW_ALREADY_STARTED",
                    message: "This interview has already started and can no longer be reconfigured. Start a new interview instead.",
                },
            };
        }

        const profile = buildProfileContext(interview.githubMetaData, interview.resumeMetaData);

        let plan: StoredPlan;
        try {
            plan = await generateInterviewPlan(deps.generateJson, { config: data, profile }, deps.now);
        } catch (err) {
            if (err instanceof PlanGenerationError) {
                console.error("❌ Interview plan generation failed:", err.originalError ?? err);
                return {
                    status: 502,
                    body: {
                        code: "PLAN_GENERATION_FAILED",
                        message: "The AI could not generate an interview plan right now. Your selections were not lost, please try again.",
                    },
                };
            }
            throw err;
        }

        const questionCount = computeQuestionCount(data.interviewType, data.durationMinutes);
        const configuration = await deps.store.saveConfiguration({
            interviewId,
            existingConfigurationId: interview.configurationId,
            userId: interview.userId,
            data,
            questionCount,
            plan,
            metadata: {
                schemaVersion: 1,
                customTechnologies: data.customTechnologies,
                plan: { model: plan.model, generatedAt: plan.generatedAt },
                profileContext: {
                    repositoriesUsed: profile.repositories.length,
                    resumeUsed: profile.resume !== null,
                },
            },
        });

        return { status: 200, body: { interviewId, configuration } };
    } catch (err) {
        console.error("❌ Interview configuration error:", err);
        return { status: 500, body: { code: "INTERNAL_ERROR", message: "Internal server error" } };
    }
}
