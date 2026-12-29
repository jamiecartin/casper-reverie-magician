-- When the first-response target starts counting. Null while the AI assistant has the chat.
ALTER TABLE "cases" ADD COLUMN "response_clock_from" TIMESTAMP(3);
UPDATE "cases" SET "response_clock_from" = "created_at";
