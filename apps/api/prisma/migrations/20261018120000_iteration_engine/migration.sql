-- CreateEnum
CREATE TYPE "public"."UserKind" AS ENUM ('HUMAN', 'AGENT');

-- CreateEnum
CREATE TYPE "public"."VersionOrigin" AS ENUM ('UPLOAD', 'EDIT', 'AGENT');

-- CreateEnum
CREATE TYPE "public"."ProposalStatus" AS ENUM ('RENDERING', 'READY', 'FAILED', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "public"."JobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "public"."AgentRuntime" AS ENUM ('HOSTED', 'LOCAL');

-- CreateEnum
CREATE TYPE "public"."AgentRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "public"."ImageVersion" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "origin" "public"."VersionOrigin" NOT NULL DEFAULT 'UPLOAD',
ADD COLUMN     "parentVersionId" TEXT,
ADD COLUMN     "recipe" JSONB;

-- AlterTable
ALTER TABLE "public"."User" ADD COLUMN     "kind" "public"."UserKind" NOT NULL DEFAULT 'HUMAN';

-- CreateTable
CREATE TABLE "public"."Proposal" (
    "id" TEXT NOT NULL,
    "baseVersionId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "origin" "public"."VersionOrigin" NOT NULL,
    "recipe" JSONB NOT NULL,
    "status" "public"."ProposalStatus" NOT NULL DEFAULT 'RENDERING',
    "mediaType" "public"."MediaType" NOT NULL,
    "url" TEXT,
    "thumbnailUrl" TEXT,
    "duration" DOUBLE PRECISION,
    "failureReason" TEXT,
    "commentId" TEXT,
    "authorId" TEXT,
    "agentRunId" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "acceptedVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Job" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "public"."JobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedBy" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Recipe" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mediaType" "public"."MediaType" NOT NULL,
    "steps" JSONB NOT NULL,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Agent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "runtime" "public"."AgentRuntime" NOT NULL DEFAULT 'HOSTED',
    "model" TEXT,
    "instructions" TEXT,
    "apiKeyCiphertext" TEXT,
    "maxRunsPerDay" INTEGER NOT NULL DEFAULT 50,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AgentRun" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "requestedById" TEXT,
    "triggerCommentId" TEXT,
    "assetVersionId" TEXT,
    "instruction" TEXT NOT NULL,
    "runtime" "public"."AgentRuntime" NOT NULL,
    "status" "public"."AgentRunStatus" NOT NULL DEFAULT 'QUEUED',
    "tokenHash" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "claimedBy" TEXT,
    "summary" TEXT,
    "failureReason" TEXT,
    "steps" JSONB,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Proposal_acceptedVersionId_key" ON "public"."Proposal"("acceptedVersionId");

-- CreateIndex
CREATE INDEX "Proposal_baseVersionId_createdAt_idx" ON "public"."Proposal"("baseVersionId", "createdAt");

-- CreateIndex
CREATE INDEX "Proposal_projectId_status_idx" ON "public"."Proposal"("projectId", "status");

-- CreateIndex
CREATE INDEX "Proposal_agentRunId_idx" ON "public"."Proposal"("agentRunId");

-- CreateIndex
CREATE INDEX "Proposal_commentId_idx" ON "public"."Proposal"("commentId");

-- CreateIndex
CREATE INDEX "Job_status_runAfter_idx" ON "public"."Job"("status", "runAfter");

-- CreateIndex
CREATE INDEX "Job_status_lockedUntil_idx" ON "public"."Job"("status", "lockedUntil");

-- CreateIndex
CREATE UNIQUE INDEX "Recipe_projectId_name_key" ON "public"."Recipe"("projectId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Agent_userId_key" ON "public"."Agent"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Agent_projectId_handle_key" ON "public"."Agent"("projectId", "handle");

-- CreateIndex
CREATE UNIQUE INDEX "AgentRun_tokenHash_key" ON "public"."AgentRun"("tokenHash");

-- CreateIndex
CREATE INDEX "AgentRun_agentId_createdAt_idx" ON "public"."AgentRun"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_projectId_createdAt_idx" ON "public"."AgentRun"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentRun_status_runtime_idx" ON "public"."AgentRun"("status", "runtime");

-- CreateIndex
CREATE INDEX "ImageVersion_parentVersionId_idx" ON "public"."ImageVersion"("parentVersionId");

-- AddForeignKey
ALTER TABLE "public"."ImageVersion" ADD CONSTRAINT "ImageVersion_parentVersionId_fkey" FOREIGN KEY ("parentVersionId") REFERENCES "public"."ImageVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."ImageVersion" ADD CONSTRAINT "ImageVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_baseVersionId_fkey" FOREIGN KEY ("baseVersionId") REFERENCES "public"."ImageVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "public"."Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_agentRunId_fkey" FOREIGN KEY ("agentRunId") REFERENCES "public"."AgentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Proposal" ADD CONSTRAINT "Proposal_acceptedVersionId_fkey" FOREIGN KEY ("acceptedVersionId") REFERENCES "public"."ImageVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Recipe" ADD CONSTRAINT "Recipe_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Recipe" ADD CONSTRAINT "Recipe_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Agent" ADD CONSTRAINT "Agent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "public"."Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Agent" ADD CONSTRAINT "Agent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Agent" ADD CONSTRAINT "Agent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AgentRun" ADD CONSTRAINT "AgentRun_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "public"."Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AgentRun" ADD CONSTRAINT "AgentRun_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AgentRun" ADD CONSTRAINT "AgentRun_triggerCommentId_fkey" FOREIGN KEY ("triggerCommentId") REFERENCES "public"."Comment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AgentRun" ADD CONSTRAINT "AgentRun_assetVersionId_fkey" FOREIGN KEY ("assetVersionId") REFERENCES "public"."ImageVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

