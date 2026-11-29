-- AlterEnum
-- CREATED replaces PENDING for newly configured interviews. PENDING is kept and treated as CREATED.
ALTER TYPE "InterviewStatus" ADD VALUE IF NOT EXISTS 'CREATED';
ALTER TYPE "InterviewStatus" ADD VALUE IF NOT EXISTS 'PAUSED';
ALTER TYPE "InterviewStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- CreateEnum
CREATE TYPE "QuestionDifficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('OPENING', 'FOLLOW_UP', 'CLARIFICATION', 'SIMPLIFICATION', 'NEW_TOPIC');

-- AlterTable
ALTER TABLE "Interview" ADD COLUMN "startedAt" TIMESTAMP(3),
ADD COLUMN "endedAt" TIMESTAMP(3),
ADD COLUMN "elapsedSeconds" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "resumedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Question" ADD COLUMN "sequence" INTEGER,
ADD COLUMN "topic" TEXT,
ADD COLUMN "difficulty" "QuestionDifficulty",
ADD COLUMN "questionType" "QuestionType",
ADD COLUMN "expectedConcepts" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "reason" TEXT,
ADD COLUMN "answeredAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AnswerEvaluation" (
    "id" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "relevance" INTEGER NOT NULL,
    "correctness" INTEGER NOT NULL,
    "completeness" INTEGER NOT NULL,
    "explanationQuality" INTEGER NOT NULL,
    "correctConcepts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "incorrectConcepts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "missingConcepts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "followUpNeeded" BOOLEAN NOT NULL,
    "recommendedFollowUp" TEXT,
    "summary" TEXT,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnswerEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AnswerEvaluation_questionId_key" ON "AnswerEvaluation"("questionId");

-- CreateIndex
CREATE UNIQUE INDEX "Question_interviewId_sequence_key" ON "Question"("interviewId", "sequence");

-- AddForeignKey
ALTER TABLE "AnswerEvaluation" ADD CONSTRAINT "AnswerEvaluation_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Question"("id") ON DELETE CASCADE ON UPDATE CASCADE;
