# Build context is the repo root (see docker-compose.yml).
FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/console/package.json apps/console/
COPY apps/widget/package.json apps/widget/
COPY apps/demo/package.json apps/demo/
RUN npm ci --workspace @crm/console --include-workspace-root

COPY apps/console apps/console
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build -w @crm/console

ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start", "-w", "@crm/console"]
