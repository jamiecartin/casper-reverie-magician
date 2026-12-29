-- Routing weights, SLA alert flags, agent status timestamps, notifications.
-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('CASE_ASSIGNED', 'SLA_WARNING', 'SLA_BREACHED');

-- AlterEnum
ALTER TYPE "ActivityType" ADD VALUE 'SLA_ALERT';

-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "status_changed_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "cases" ADD COLUMN     "first_response_breached_at" TIMESTAMP(3),
ADD COLUMN     "first_response_warned_at" TIMESTAMP(3),
ADD COLUMN     "resolution_breached_at" TIMESTAMP(3),
ADD COLUMN     "resolution_warned_at" TIMESTAMP(3),
ALTER COLUMN "case_number" SET DEFAULT ''::text;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "routing_weights" JSONB NOT NULL DEFAULT '{"skill":3,"load":2,"p1Bonus":3,"p2Bonus":2}';

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "type" "NotificationType" NOT NULL,
    "case_id" UUID,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_agent_id_read_at_created_at_idx" ON "notifications"("agent_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "cases_organization_id_status_owner_id_idx" ON "cases"("organization_id", "status", "owner_id");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

