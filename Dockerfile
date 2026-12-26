# jolts — full-stack container (React web app + Node/Express API + Chromium browser runtime)

FROM node:24-bookworm-slim AS web-build
WORKDIR /app/web
COPY web/package.json ./
RUN npm install --no-audit --no-fund
COPY web/ ./
# Vite writes the built site into /app/server/public
RUN npm run build

FROM node:24-bookworm-slim AS server-deps
WORKDIR /app/server
COPY server/package.json ./
RUN npm install --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    CHROMIUM_PATH=/usr/bin/chromium
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
COPY server/package.json ./
COPY --from=server-deps /app/server/node_modules ./node_modules
COPY server/src ./src
COPY server/tsconfig.json ./
COPY --from=web-build /app/server/public ./public

RUN mkdir -p /data && chown -R node:node /app /data
USER node
EXPOSE 8080

# node:24 runs the TypeScript server directly (no build step needed).
CMD ["node", "src/index.ts"]
