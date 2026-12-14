FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY backend ./backend
COPY staging/boot.js ./staging/boot.js
ENV NEXUS_CLOUD_STAGING=true NODE_ENV=production PORT=8080
USER node
EXPOSE 8080
CMD ["node", "staging/boot.js"]
