import type { Prisma, PrismaClient } from "@prisma/client";
import type { ConfigStore } from "./service";

/** Prisma-backed persistence for interview configurations. */
export function createPrismaConfigStore(prisma: PrismaClient): ConfigStore {
    return {
        async findInterview(id) {
            const row = await prisma.interview.findUnique({
                where: { id },
                select: {
                    id: true,
                    userId: true,
                    status: true,
                    configurationId: true,
                    githubMetaData: true,
                    resumeMetaData: true,
                    _count: { select: { questions: true } },
                },
            });
            if (!row) return null;
            return {
                id: row.id,
                userId: row.userId,
                status: row.status,
                configurationId: row.configurationId,
                githubMetaData: row.githubMetaData,
                resumeMetaData: row.resumeMetaData,
                savedQuestionCount: row._count.questions,
            };
        },

        async saveConfiguration(args) {
            const fields = {
                userId: args.userId,
                targetRole: args.data.targetRole,
                experienceLevel: args.data.experienceLevel,
                interviewType: args.data.interviewType,
                difficulty: args.data.difficulty,
                durationMinutes: args.data.durationMinutes,
                technologies: args.data.technologies,
                questionCount: args.questionCount,
                plan: args.plan as unknown as Prisma.InputJsonValue,
                metadata: args.metadata as unknown as Prisma.InputJsonValue,
            };

            return prisma.$transaction(async (tx) => {
                const configuration = args.existingConfigurationId
                    ? await tx.interviewConfiguration.update({
                          where: { id: args.existingConfigurationId },
                          data: fields,
                      })
                    : await tx.interviewConfiguration.create({ data: fields });

                await tx.interview.update({
                    where: { id: args.interviewId },
                    data: { configurationId: configuration.id, status: "CREATED" },
                });

                return configuration;
            });
        },
    };
}
