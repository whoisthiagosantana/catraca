FROM node:26-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./

# Imagem dos gates: com dependências de desenvolvimento e os testes.
FROM base AS test
RUN npm ci --no-audit --no-fund
COPY . .
CMD ["npm", "run", "check"]

FROM base AS runtime
ENV NODE_ENV=production
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY src ./src
COPY migrations ./migrations
USER node
CMD ["node", "src/main.ts"]
