-- CreateEnum
CREATE TYPE "TargetRole" AS ENUM ('SDE_INTERN', 'FRONTEND_DEVELOPER', 'BACKEND_DEVELOPER', 'FULL_STACK_DEVELOPER', 'JAVA_DEVELOPER', 'PYTHON_DEVELOPER', 'DATA_ANALYST', 'DEVOPS_ENGINEER', 'SYSTEM_DESIGN_ENGINEER');

-- CreateEnum
CREATE TYPE "ExperienceLevel" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "InterviewType" AS ENUM ('DSA', 'TECHNICAL_FUNDAMENTALS', 'FRONTEND_DEVELOPMENT', 'BACKEND_DEVELOPMENT', 'FULL_STACK_DEVELOPMENT', 'SYSTEM_DESIGN', 'HR_BEHAVIORAL', 'PROJECT_DISCUSSION', 'MIXED_TECHNICAL');

-- CreateEnum
CREATE TYPE "InterviewDifficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD', 'ADAPTIVE');

-- AlterTable
ALTER TABLE "Interview" ADD COLUMN "configurationId" TEXT;

-- CreateTable
CREATE TABLE "InterviewConfiguration" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "targetRole" "TargetRole" NOT NULL,
    "experienceLevel" "ExperienceLevel" NOT NULL,
    "interviewType" "InterviewType" NOT NULL,
    "difficulty" "InterviewDifficulty" NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "technologies" TEXT[],
    "questionCount" INTEGER NOT NULL,
    "plan" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InterviewConfiguration_userId_idx" ON "InterviewConfiguration"("userId");

-- CreateIndex
CREATE INDEX "Interview_configurationId_idx" ON "Interview"("configurationId");

-- AddForeignKey
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_configurationId_fkey" FOREIGN KEY ("configurationId") REFERENCES "InterviewConfiguration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewConfiguration" ADD CONSTRAINT "InterviewConfiguration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
