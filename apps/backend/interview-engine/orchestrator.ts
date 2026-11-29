import {
    buildProfileContext,
    type GenerateJson,
    type GenerateOptions,
    type ProfileContext,
    type StoredPlan,
} from "../interview-config/planning";
import type { HttpResult } from "../interview-config/service";
import { AiCallError, classifyAiError, invalidOutput } from "../lib/ai-errors";
import {
    classifyAnswer,
    clampDifficulty,
    decideNextQuestion,
    difficultyBounds,
    suggestTopics,
    summarizeCoverage,
    summarizePerformance,
    type Turn,
} from "./difficulty";
import { KeyedMutex } from "./mutex";
import type { EngineStore, TransitionPatch } from "./ports";
import {
    buildEvaluationPrompt,
    buildNextQuestionPrompt,
} from "./prompt";
import { withRetries } from "./retry";
import {
    EvaluationOutput,
    NextQuestionOutput,
    SubmitAnswerBody,
    checkNextQuestion,
    parseImageDataUrl,
    parseModelJson,
    toIssues,
    type ValidatedNextQuestion,
} from "./schema";
import {
    buildTimer,
    currentElapsedSeconds,
    evaluateCompletion,
    isWrapUpNear,
    normalizeStatus,
    planTransition,
    storedStatusesFor,
    type InterviewAction,
} from "./state";
import type {
    EngineConfiguration,
    EngineInterview,
    ExpressionMetrics,
    InterviewState,
    NewQuestion,
    QuestionDifficulty,
    QuestionRecord,
    SpeechMetrics,
    StoredEvaluation,
} from "./types";

export interface OrchestratorDeps {
    store: EngineStore;
    generateJson: GenerateJson;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
    /** Attempts per AI step, including the first. Default 3. */
    maxAiAttempts?: number;
    /** Time limit for one model call. Default 20s. */
    aiTimeoutMs?: number;
    /** Total time budget for one AI step across all attempts. Default 50s. */
    aiDeadlineMs?: number;
    retryBaseDelayMs?: number;
}

export interface PublicQuestion {
    id: string;
    sequence: number;
    question: string;
    topic: string;
    difficulty: QuestionDifficulty;
    questionType: string;
}

const PLAN_DIFFICULTY: Record<string, QuestionDifficulty> = { Easy: "EASY", Medium: "MEDIUM", Hard: "HARD" };

const STATE_ERRORS: Record<InterviewState, { code: string; message: string }> = {
    CREATED: { code: "INTERVIEW_NOT_STARTED", message: "The interview has not started yet." },
    IN_PROGRESS: { code: "INTERVIEW_IN_PROGRESS", message: "The interview is in progress." },
    PAUSED: { code: "INTERVIEW_PAUSED", message: "The interview is paused. Resume it to continue." },
    COMPLETED: { code: "INTERVIEW_COMPLETED", message: "This interview is completed and no longer accepts answers." },
    CANCELLED: { code: "INTERVIEW_CANCELLED", message: "This interview was cancelled and no longer accepts answers." },
};

function fail(status: number, code: string, message: string, extra: Record<string, unknown> = {}): HttpResult {
    return { status, body: { code, message, ...extra } };
}

function publicQuestion(q: QuestionRecord): PublicQuestion {
    return {
        id: q.id,
        sequence: q.sequence,
        question: q.question,
        topic: q.topic,
        difficulty: q.difficulty,
        questionType: q.questionType,
    };
}

function parseFeedback(feedback: string | null): { expressionMetrics?: ExpressionMetrics } {
    if (!feedback) return {};
    try {
        const parsed = JSON.parse(feedback) as unknown;
        return typeof parsed === "object" && parsed !== null ? (parsed as { expressionMetrics?: ExpressionMetrics }) : {};
    } catch {
        return {};
    }
}

/** Maps an AI failure to an HTTP response. The candidate's answer is already saved at this point. */
export function aiFailureResult(err: AiCallError): HttpResult {
    const extra = { answerSaved: true, retryable: err.retryable };
    switch (err.kind) {
        case "RATE_LIMIT":
            return fail(503, "AI_RATE_LIMITED", "The AI service is busy right now. Your answer is saved, please try again in a moment.", {
                ...extra,
                retryAfterSeconds: err.retryAfterSeconds ?? 5,
            });
        case "TIMEOUT":
        case "UNAVAILABLE":
            return fail(503, "AI_UNAVAILABLE", "The AI service did not respond in time. Your answer is saved, please try again.", {
                ...extra,
                retryAfterSeconds: 3,
            });
        case "INVALID_OUTPUT":
            return fail(502, "AI_INVALID_RESPONSE", "The AI returned an unusable response. Your answer is saved, please try again.", extra);
        case "AUTH":
            return fail(503, "AI_AUTH_FAILED", "The AI service is not configured correctly. Please contact support.", extra);
        default:
            return fail(502, "AI_ERROR", "The AI service failed. Your answer is saved, please try again.", extra);
    }
}

type Loaded =
    | { ok: true; interview: EngineInterview; config: EngineConfiguration; plan: StoredPlan }
    | { ok: false; result: HttpResult };

/**
 * Owns interview state. The browser never decides what is asked next or when the interview ends.
 *
 * Answer flow (idempotent, safe to retry):
 *   1. claim the answer (stored once)
 *   2. evaluate it with the AI and store the evaluation
 *   3. decide the next question type and difficulty (deterministic policy)
 *   4. generate the next question with the AI, validate it and store it, or complete the interview
 * A retry after a failure at any step resumes at the first step that is not yet stored.
 */
export class InterviewOrchestrator {
    private readonly store: EngineStore;
    private readonly generateJson: GenerateJson;
    private readonly now: () => Date;
    private readonly sleep?: (ms: number) => Promise<void>;
    private readonly maxAiAttempts: number;
    private readonly aiTimeoutMs: number;
    private readonly aiDeadlineMs: number;
    private readonly retryBaseDelayMs: number;
    private readonly mutex = new KeyedMutex();

    constructor(deps: OrchestratorDeps) {
        this.store = deps.store;
        this.generateJson = deps.generateJson;
        this.now = deps.now ?? (() => new Date());
        this.sleep = deps.sleep;
        this.maxAiAttempts = deps.maxAiAttempts ?? 3;
        this.aiTimeoutMs = deps.aiTimeoutMs ?? 20_000;
        this.aiDeadlineMs = deps.aiDeadlineMs ?? 50_000;
        this.retryBaseDelayMs = deps.retryBaseDelayMs ?? 500;
    }

    // -----------------------------------------------------------------------
    // Session
    // -----------------------------------------------------------------------

    async getSession(interviewId: string): Promise<HttpResult> {
        const interview = await this.store.loadInterview(interviewId);
        if (!interview) return fail(404, "INTERVIEW_NOT_FOUND", "Interview not found");
        return { status: 200, body: this.sessionBody(interview) };
    }

    private sessionBody(interview: EngineInterview) {
        const state = normalizeStatus(interview.status);
        const config = interview.configuration;
        const questions = interview.questions;
        const last = questions[questions.length - 1];
        const live = state === "IN_PROGRESS" || state === "PAUSED";

        const awaiting = live && last && last.answer === null ? last : null;
        const needsProcessing = live && last && last.answer !== null ? last : null;

        return {
            interviewId: interview.id,
            status: state,
            configured: Boolean(config?.plan),
            configuration: config
                ? {
                      targetRole: config.targetRole,
                      experienceLevel: config.experienceLevel,
                      interviewType: config.interviewType,
                      difficulty: config.difficulty,
                      technologies: config.technologies,
                      durationMinutes: config.durationMinutes,
                  }
                : null,
            timer: config ? buildTimer(config.durationMinutes, interview, this.now()) : null,
            questionNumber: questions.length,
            currentQuestion: awaiting ? publicQuestion(awaiting) : null,
            // The last answer was saved but the next question has not been created yet (for example after an AI failure).
            pendingAnswer: needsProcessing ? { questionId: needsProcessing.id, answer: needsProcessing.answer } : null,
            history: questions
                .filter((q) => q.answer !== null)
                .map((q) => ({ ...publicQuestion(q), answer: q.answer as string })),
            coveredTopics: summarizeCoverage(questions.map((q) => ({ topic: q.topic, correctness: null }))).map((c) => ({
                topic: c.topic,
                asked: c.asked,
            })),
            completed: state === "COMPLETED",
        };
    }

    private async load(interviewId: string): Promise<Loaded> {
        const interview = await this.store.loadInterview(interviewId);
        if (!interview) return { ok: false, result: fail(404, "INTERVIEW_NOT_FOUND", "Interview not found") };
        const config = interview.configuration;
        if (!config?.plan) {
            return { ok: false, result: fail(409, "NOT_CONFIGURED", "This interview has not been configured yet.") };
        }
        return { ok: true, interview, config, plan: config.plan };
    }

    // -----------------------------------------------------------------------
    // Lifecycle actions
    // -----------------------------------------------------------------------

    async start(interviewId: string): Promise<HttpResult> {
        return this.mutex.run(interviewId, async () => {
            try {
                const loaded = await this.load(interviewId);
                if (!loaded.ok) return loaded.result;
                const { interview, config, plan } = loaded;

                const transition = planTransition(interview.status, "start");
                if (!transition.ok) return fail(409, transition.code, transition.message);
                if (transition.noop) return { status: 200, body: this.sessionBody(interview) };

                const first = plan.initialQuestions[0];
                if (!first) return fail(409, "NOT_CONFIGURED", "The interview plan has no opening question.");

                const now = this.now();
                const opening: NewQuestion = {
                    sequence: 1,
                    question: first.question,
                    topic: first.topic,
                    difficulty: clampDifficulty(PLAN_DIFFICULTY[first.difficulty] ?? "MEDIUM", difficultyBounds(config.difficulty)),
                    questionType: "OPENING",
                    expectedConcepts: [],
                    reason: "Opening question from the interview plan.",
                };
                await this.store.startWithOpening(
                    interviewId,
                    storedStatusesFor("CREATED"),
                    { status: "IN_PROGRESS", startedAt: now, elapsedSeconds: 0, resumedAt: now },
                    opening,
                );
                return this.sessionResult(interviewId);
            } catch (err) {
                return this.unexpected("start", err);
            }
        });
    }

    pause(interviewId: string) {
        return this.applyAction(interviewId, "pause");
    }
    resume(interviewId: string) {
        return this.applyAction(interviewId, "resume");
    }
    end(interviewId: string) {
        return this.applyAction(interviewId, "end");
    }
    cancel(interviewId: string) {
        return this.applyAction(interviewId, "cancel");
    }

    /** Pause, resume, end and cancel use compare-and-set updates, so they never wait behind a slow AI call. */
    private async applyAction(interviewId: string, action: Exclude<InterviewAction, "start">): Promise<HttpResult> {
        try {
            const interview = await this.store.loadInterview(interviewId);
            if (!interview) return fail(404, "INTERVIEW_NOT_FOUND", "Interview not found");

            const transition = planTransition(interview.status, action);
            if (!transition.ok) return fail(409, transition.code, transition.message);
            if (transition.noop) return { status: 200, body: this.sessionBody(interview) };

            const now = this.now();
            const elapsedSeconds = currentElapsedSeconds(interview, now);
            let from: string[];
            let patch: TransitionPatch;
            switch (action) {
                case "pause":
                    from = storedStatusesFor("IN_PROGRESS");
                    patch = { status: "PAUSED", elapsedSeconds, resumedAt: null };
                    break;
                case "resume":
                    from = storedStatusesFor("PAUSED");
                    patch = { status: "IN_PROGRESS", resumedAt: now };
                    break;
                case "end":
                    from = ["IN_PROGRESS", "PAUSED"];
                    patch = { status: "COMPLETED", elapsedSeconds, resumedAt: null, endedAt: now };
                    break;
                case "cancel":
                    from = ["CREATED", "PENDING", "IN_PROGRESS", "PAUSED"];
                    patch = { status: "CANCELLED", elapsedSeconds, resumedAt: null, endedAt: now };
                    break;
            }
            await this.store.transition(interviewId, from, patch);
            // If another request changed the status first, the reloaded session shows the real state.
            return this.sessionResult(interviewId);
        } catch (err) {
            return this.unexpected(action, err);
        }
    }

    private async sessionResult(interviewId: string): Promise<HttpResult> {
        const fresh = await this.store.loadInterview(interviewId);
        if (!fresh) return fail(404, "INTERVIEW_NOT_FOUND", "Interview not found");
        return { status: 200, body: this.sessionBody(fresh) };
    }

    private unexpected(what: string, err: unknown): HttpResult {
        console.error(`❌ Interview engine error (${what}):`, err);
        return fail(500, "INTERNAL_ERROR", "Internal server error");
    }

    // -----------------------------------------------------------------------
    // Answer submission
    // -----------------------------------------------------------------------

    async submitAnswer(interviewId: string, rawBody: unknown): Promise<HttpResult> {
        const parsed = SubmitAnswerBody.safeParse(rawBody);
        if (!parsed.success) {
            return fail(400, "VALIDATION_ERROR", "Invalid answer", { errors: toIssues(parsed.error) });
        }
        const receivedAt = this.now();
        return this.mutex.run(interviewId, async () => {
            try {
                return await this.processAnswer(interviewId, parsed.data, receivedAt);
            } catch (err) {
                if (err instanceof AiCallError) return aiFailureResult(err);
                return this.unexpected("answer", err);
            }
        });
    }

    private async processAnswer(
        interviewId: string,
        input: { questionId: string; answer: string; speechMetrics?: SpeechMetrics; image?: string },
        receivedAt: Date,
    ): Promise<HttpResult> {
        const loaded = await this.load(interviewId);
        if (!loaded.ok) return loaded.result;
        let interview = loaded.interview;
        const { config, plan } = loaded;

        const state = normalizeStatus(interview.status) as InterviewState;
        const question = interview.questions.find((q) => q.id === input.questionId);
        if (!question) return fail(404, "QUESTION_NOT_FOUND", "Question not found for this interview");

        const hasNext = (q: QuestionRecord) => interview.questions.some((o) => o.sequence === q.sequence + 1);

        if (question.answer !== null) {
            // The same answer sent again: a network retry or a double click.
            if (question.answer !== input.answer) {
                return fail(409, "ANSWER_ALREADY_SUBMITTED", "This question was already answered.");
            }
            const finished = state === "COMPLETED" || state === "CANCELLED";
            if (question.evaluation && (hasNext(question) || finished)) {
                return { status: 200, body: this.outcomeBody(interview, question, true) };
            }
            if (state === "PAUSED" || state === "CANCELLED") return fail(409, STATE_ERRORS[state].code, STATE_ERRORS[state].message);
        } else {
            if (state !== "IN_PROGRESS") return fail(409, STATE_ERRORS[state].code, STATE_ERRORS[state].message);
            const last = interview.questions[interview.questions.length - 1];
            if (last?.id !== question.id) {
                return fail(409, "STALE_QUESTION", "This is not the current question.");
            }
            const claimed = await this.store.claimAnswer(question.id, input.answer, receivedAt);
            if (!claimed) {
                return fail(409, "REQUEST_IN_PROGRESS", "This answer is already being processed. Try again in a moment.", { retryable: true });
            }
            question.answer = input.answer;
            question.answeredAt = receivedAt;
        }

        // Step 1: evaluate the answer (skipped when it was stored by an earlier attempt).
        if (!question.evaluation) {
            const image = input.image ? parseImageDataUrl(input.image) : null;
            const { evaluation, visual } = await this.evaluateAnswer(config, question, input.answer, image);
            const feedback = JSON.stringify({
                ...(input.speechMetrics ? { speechMetrics: input.speechMetrics } : {}),
                ...(visual ? { expressionMetrics: visual } : {}),
            });
            await this.store.saveEvaluation({ questionId: question.id, evaluation, feedback: feedback === "{}" ? null : feedback });
        }

        // The interview may have been paused, ended or cancelled while the AI was working.
        const fresh = await this.store.loadInterview(interviewId);
        if (!fresh) return fail(404, "INTERVIEW_NOT_FOUND", "Interview not found");
        interview = fresh;
        const current = interview.questions.find((q) => q.id === question.id) ?? question;
        const freshState = normalizeStatus(interview.status) as InterviewState;
        if (freshState !== "IN_PROGRESS") {
            return { status: 200, body: this.outcomeBody(interview, current, false) };
        }
        if (interview.questions.some((o) => o.sequence === current.sequence + 1)) {
            return { status: 200, body: this.outcomeBody(interview, current, false) };
        }

        // Step 2: decide whether the interview is over.
        const now = this.now();
        const elapsed = currentElapsedSeconds(interview, receivedAt > now ? now : receivedAt);
        const answeredCount = interview.questions.filter((q) => q.answer !== null).length;
        const completionInput = {
            answeredCount,
            plannedQuestionCount: plan.questionCount,
            durationSeconds: config.durationMinutes * 60,
            elapsedSeconds: elapsed,
        };
        const completion = evaluateCompletion(completionInput);
        if (completion.complete) {
            await this.store.transition(interviewId, ["IN_PROGRESS"], {
                status: "COMPLETED",
                elapsedSeconds: currentElapsedSeconds(interview, now),
                resumedAt: null,
                endedAt: now,
            });
            const done = (await this.store.loadInterview(interviewId)) ?? interview;
            return { status: 200, body: { ...this.outcomeBody(done, current, false), completionReason: completion.reason } };
        }

        // Step 3: decide the kind of question, then generate and store it.
        const next = await this.generateNextQuestion({
            config,
            plan,
            profile: buildProfileContext(interview.githubMetaData, interview.resumeMetaData),
            interview,
            elapsedSeconds: elapsed,
            wrapUp: isWrapUpNear(completionInput),
        });
        await this.store.appendQuestion(interviewId, { ...next, sequence: current.sequence + 1 });

        const result = (await this.store.loadInterview(interviewId)) ?? interview;
        const refreshed = result.questions.find((q) => q.id === question.id) ?? current;
        return { status: 200, body: this.outcomeBody(result, refreshed, false) };
    }

    private outcomeBody(interview: EngineInterview, answered: QuestionRecord, replayed: boolean) {
        const state = normalizeStatus(interview.status);
        const config = interview.configuration;
        const next = interview.questions.find((q) => q.sequence === answered.sequence + 1);
        const live = state === "IN_PROGRESS" || state === "PAUSED";
        return {
            replayed,
            status: state,
            completed: state === "COMPLETED",
            question: live && next ? publicQuestion(next) : null,
            questionNumber: interview.questions.length,
            visual: parseFeedback(answered.feedback).expressionMetrics ?? null,
            timer: config ? buildTimer(config.durationMinutes, interview, this.now()) : null,
        };
    }

    // -----------------------------------------------------------------------
    // AI steps
    // -----------------------------------------------------------------------

    private withAi<T>(fn: (attempt: number) => Promise<T>): Promise<T> {
        const nowMs = () => this.now().getTime();
        return withRetries(fn, {
            maxAttempts: this.maxAiAttempts,
            baseDelayMs: this.retryBaseDelayMs,
            maxDelayMs: 8000,
            deadlineAt: nowMs() + this.aiDeadlineMs,
            now: nowMs,
            sleep: this.sleep,
        });
    }

    /** One model call: classifies transport errors and rejects non-JSON text. */
    private async callModel(prompt: string, options: GenerateOptions): Promise<{ json: unknown; model: string }> {
        let response: { text: string; model: string };
        try {
            response = await this.generateJson(prompt, { ...options, timeoutMs: this.aiTimeoutMs });
        } catch (err) {
            throw classifyAiError(err);
        }
        try {
            return { json: parseModelJson(response.text), model: response.model };
        } catch {
            throw invalidOutput("The model response was not valid JSON");
        }
    }

    private async evaluateAnswer(
        config: EngineConfiguration,
        question: QuestionRecord,
        answer: string,
        image: { mimeType: string; data: string } | null,
    ): Promise<{ evaluation: StoredEvaluation; visual: ExpressionMetrics | null }> {
        const prompt = buildEvaluationPrompt({
            config,
            question: {
                text: question.question,
                topic: question.topic,
                difficulty: question.difficulty,
                expectedConcepts: question.expectedConcepts,
            },
            answer,
            hasImage: image !== null,
        });

        return this.withAi(async () => {
            const { json, model } = await this.callModel(prompt, image ? { image } : {});
            const parsed = EvaluationOutput.safeParse(json);
            if (!parsed.success) {
                throw invalidOutput(`Evaluation failed validation: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
            }
            const { visual, ...rest } = parsed.data;
            return {
                evaluation: {
                    ...rest,
                    recommendedFollowUp: rest.recommendedFollowUp ?? null,
                    summary: rest.summary ?? null,
                    model,
                },
                visual: image && visual ? visual : null,
            };
        });
    }

    private async generateNextQuestion(args: {
        config: EngineConfiguration;
        plan: StoredPlan;
        profile: ProfileContext;
        interview: EngineInterview;
        elapsedSeconds: number;
        wrapUp: boolean;
    }): Promise<ValidatedNextQuestion> {
        const { config, plan, profile, interview } = args;
        const evaluated = interview.questions.filter((q) => q.answer !== null && q.evaluation !== null);
        const latest = evaluated[evaluated.length - 1];
        if (!latest?.evaluation) throw new Error("No evaluated answer to build the next question from");

        const turns: Turn[] = evaluated.map((q) => ({
            topic: q.topic,
            difficulty: q.difficulty,
            questionType: q.questionType,
            quality: classifyAnswer(q.evaluation as StoredEvaluation),
        }));
        const directive = decideNextQuestion(turns, config.difficulty);
        const coverage = summarizeCoverage(
            interview.questions.map((q) => ({ topic: q.topic, correctness: q.evaluation?.correctness ?? null })),
        );
        const performance = summarizePerformance(
            evaluated.map((q) => q.evaluation as StoredEvaluation),
            turns,
        );
        const planTopics = plan.topics.map((t) => t.name);
        const previousQuestions = interview.questions.map((q) => q.question);
        const remainingMinutes = (config.durationMinutes * 60 - args.elapsedSeconds) / 60;

        let correction: string | undefined;
        return this.withAi(async () => {
            const prompt = buildNextQuestionPrompt({
                config,
                profile,
                planSummary: plan.summary,
                followUpStrategy: plan.followUpStrategy,
                planTopics,
                history: evaluated.map((q) => ({
                    sequence: q.sequence,
                    topic: q.topic,
                    difficulty: q.difficulty,
                    question: q.question,
                    answer: q.answer as string,
                })),
                latestEvaluation: latest.evaluation as StoredEvaluation,
                coverage,
                suggestedTopics: suggestTopics(planTopics, coverage),
                performance,
                remainingMinutes,
                wrapUp: args.wrapUp,
                directive,
                previousQuestions,
                correction,
            });

            const { json } = await this.callModel(prompt, {});
            const parsed = NextQuestionOutput.safeParse(json);
            if (!parsed.success) {
                correction = "the JSON did not match the required shape";
                throw invalidOutput(`Next question failed validation: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
            }
            const checked = checkNextQuestion(parsed.data, { directive, previousQuestions });
            if (!checked.ok) {
                correction = checked.error;
                throw invalidOutput(checked.error);
            }
            return checked.value;
        });
    }
}
