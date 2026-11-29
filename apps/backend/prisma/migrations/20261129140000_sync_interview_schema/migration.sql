-- Brings databases created from the initial migration in line with schema.prisma.
-- The Interview columns, the "Pre" status and the optional user relation were added
-- to schema.prisma without a migration. Every statement is idempotent, so this is a
-- no-op for databases that were already synchronised with `prisma db push`.

-- AlterEnum
ALTER TYPE "InterviewStatus" ADD VALUE IF NOT EXISTS 'Pre';

-- AlterTable
ALTER TABLE "Interview"
    ADD COLUMN IF NOT EXISTS "githubMetaData" TEXT,
    ADD COLUMN IF NOT EXISTS "resumeMetaData" TEXT,
    ADD COLUMN IF NOT EXISTS "assessment" TEXT,
    ALTER COLUMN "userId" DROP NOT NULL,
    ALTER COLUMN "title" DROP NOT NULL;

-- Optional relation: deleting a user keeps the interview (ON DELETE SET NULL).
ALTER TABLE "Interview" DROP CONSTRAINT IF EXISTS "Interview_userId_fkey";
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
