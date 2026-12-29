# Build context is the repo root (see docker-compose.yml).
# The API image also builds and serves the chat widget (GET /widget.js).
FROM node:24-bookworm-slim
# Prisma's migration engine links against OpenSSL, which the slim image leaves out.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/console/package.json apps/console/
COPY apps/widget/package.json apps/widget/
COPY apps/demo/package.json apps/demo/
# The API's postinstall runs `prisma generate`, which needs the schema and config.
COPY apps/api/prisma apps/api/prisma
COPY apps/api/prisma.config.ts apps/api/
RUN npm ci --workspace @crm/api --workspace @crm/widget --include-workspace-root

COPY apps/widget apps/widget
RUN npm run build -w @crm/widget
COPY apps/api apps/api
RUN npm run build -w @crm/api

EXPOSE 4000
# Apply migrations, seed demo data if the database is empty, then start.
CMD ["sh", "-c", "npm run db:deploy -w @crm/api && npm run db:seed -w @crm/api && exec node apps/api/dist/main.js"]
