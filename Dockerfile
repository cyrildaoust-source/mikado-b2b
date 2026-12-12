FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
COPY package.json package-lock.json ./
# Le postinstall lance « prisma generate » : le schéma doit déjà être là.
COPY prisma ./prisma
RUN npm ci && npx playwright install --with-deps chromium
COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev \
    && chown -R node:node /app /opt/playwright
# DATABASE_URL (PostgreSQL) vient de l'environnement au démarrage, jamais de l'image.
ENV NODE_ENV=production PORT=3000
USER node
EXPOSE 3000
CMD ["npm", "run", "docker-start"]
