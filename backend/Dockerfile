# Cloud Run image. Set secrets as Cloud Run environment variables, not in this image.
# Required at runtime: MONGODB_URI, JWT_SECRET, JWT_REFRESH_SECRET, FRONTEND_URL,
# SMTP_HOST, SMTP_USER, SMTP_PASS, TWILIO_SID, TWILIO_TOKEN, TWILIO_PHONE, MOBILE_API_KEY.
FROM node:24.14.1-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --no-audit --no-fund \
    && npm cache clean --force

COPY server.js ./
COPY src ./src
COPY database ./database

RUN mkdir -p uploads && chown -R node:node /app
USER node

EXPOSE 8080

CMD ["node", "server.js"]
