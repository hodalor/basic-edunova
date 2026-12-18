# Cloud Run's GitHub trigger builds from the repository root.
# The API source lives in backend/.
FROM node:24.14.1-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund \
    && npm cache clean --force

COPY backend/server.js ./
COPY backend/src ./src
COPY backend/database ./database

RUN mkdir -p uploads && chown -R node:node /app
USER node

EXPOSE 8080

CMD ["node", "server.js"]
