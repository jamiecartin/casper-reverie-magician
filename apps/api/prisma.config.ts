import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Local dev keeps one .env at the repo root; Docker passes real env vars.
config({ path: "../../.env", quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Optional here so `prisma generate` works without a database (e.g. during `docker build`).
    // Commands that touch the database (migrate, seed) fail clearly if it's missing.
    url: process.env.DATABASE_URL,
  },
});
