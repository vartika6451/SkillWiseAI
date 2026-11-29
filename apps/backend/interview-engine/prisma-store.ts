import type { InterviewStatus, PrismaClient } from "@prisma/client";
import type { StoredPlan } from "../interview-config/planning";
import type { EngineStore, TransitionPatch } from "./ports";
import type { EngineInterview, NewQuestion, QuestionRecord, StoredEvaluation } from "./types";

function toPatchData(patch: TransitionPatch) {
    return {
        status: patch.status as InterviewStatus,
        startedAt: patch.startedAt,
        endedAt: patch.endedAt,
        elapsedSeconds: patch.elapsedSeconds,
        resumedAt: patch.resumedAt,
    };
}

function toQuestionData(interviewId: string, q: NewQuestion) {
    return {
        interviewId,
        sequence: q.sequence,
        question: q.question,
        topic: q.topic,
        difficulty: q.difficulty,
        questionType: q.questionType,
        expectedConcepts: q.expectedConcepts,
        reason: q.reason,
    };
}

/** Prisma-backed persistence for the interview engine. */
export function createPrismaEngineStore(prisma: PrismaClient): EngineStore {
    return {
        async loadInterview(id) {
            const row = await prisma.interview.findUnique({
                where: { id },
                include: {
                    configuration: true,
                    questions: {
                        // Rows saved by the legacy flow have no sequence and are not part of the engine.
                        where: { sequence: { not: null } },
                        orderBy: { sequence: "asc" },
                        include: { evaluation: true },
                    },
                },
            });
            if (!row) return null;

            const questions: QuestionRecord[] = row.questions.map((q) => ({
                id: q.id,
                sequence: q.sequence as number,
                question: q.question,
                topic: q.topic ?? "General",
                difficulty: q.difficulty ?? "MEDIUM",
                questionType: q.questionType ?? "FOLLOW_UP",
                expectedConcepts: q.expectedConcepts ?? [],
                reason: q.reason,
                answer: q.answer,
                answeredAt: q.answeredAt,
                createdAt: q.createdAt,
                feedback: q.feedback,
                evaluation: q.evaluation
                    ? {
                          relevance: q.evaluation.relevance,
                          correctness: q.evaluation.correctness,
                          completeness: q.evaluation.completeness,
                          explanationQuality: q.evaluation.explanationQuality,
                          correctConcepts: q.evaluation.correctConcepts ?? [],
                          incorrectConcepts: q.evaluation.incorrectConcepts ?? [],
                          missingConcepts: q.evaluation.missingConcepts ?? [],
                          followUpNeeded: q.evaluation.followUpNeeded,
                          recommendedFollowUp: q.evaluation.recommendedFollowUp,
                          summary: q.evaluation.summary,
                          model: q.evaluation.model,
                      }
                    : null,
            }));

            const interview: EngineInterview = {
                id: row.id,
                status: row.status,
                configuration: row.configuration
                    ? {
                          targetRole: row.configuration.targetRole,
                          experienceLevel: row.configuration.experienceLevel,
                          interviewType: row.configuration.interviewType,
                          difficulty: row.configuration.difficulty,
                          durationMinutes: row.configuration.durationMinutes,
                          technologies: row.configuration.technologies,
                          questionCount: row.configuration.questionCount,
                          plan: row.configuration.plan as unknown as StoredPlan | null,
                      }
                    : null,
                githubMetaData: row.githubMetaData,
                resumeMetaData: row.resumeMetaData,
                startedAt: row.startedAt,
                endedAt: row.endedAt,
                elapsedSeconds: row.elapsedSeconds,
                resumedAt: row.resumedAt,
                questions,
            };
            return interview;
        },

        async transition(id, from, patch) {
            const result = await prisma.interview.updateMany({
                where: { id, status: { in: from as InterviewStatus[] } },
                data: toPatchData(patch),
            });
            return result.count === 1;
        },

        async startWithOpening(id, from, patch, opening) {
            return prisma.$transaction(async (tx) => {
                const result = await tx.interview.updateMany({
                    where: { id, status: { in: from as InterviewStatus[] } },
                    data: toPatchData(patch),
                });
                if (result.count !== 1) return false;
                await tx.question.create({ data: toQuestionData(id, opening) });
                return true;
            });
        },

        async claimAnswer(questionId, answer, answeredAt) {
            const result = await prisma.question.updateMany({
                where: { id: questionId, answer: null },
                data: { answer, answeredAt },
            });
            return result.count === 1;
        },

        async saveEvaluation({ questionId, evaluation, feedback }) {
            const data: StoredEvaluation = evaluation;
            await prisma.$transaction(async (tx) => {
                // `update: {}` keeps the first stored evaluation if a retry arrives after it was saved.
                await tx.answerEvaluation.upsert({
                    where: { questionId },
                    create: { questionId, ...data },
                    update: {},
                });
                if (feedback !== null) {
                    await tx.question.update({ where: { id: questionId }, data: { feedback } });
                }
            });
        },

        async appendQuestion(interviewId, question) {
            try {
                await prisma.question.create({ data: toQuestionData(interviewId, question) });
                return "CREATED";
            } catch (err) {
                // P2002 = unique constraint on (interviewId, sequence): another request already created it.
                if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") return "EXISTS";
                throw err;
            }
        },
    };
}
