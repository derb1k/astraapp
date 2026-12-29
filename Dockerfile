FROM node:22-alpine AS build
WORKDIR /app/miniapp
COPY miniapp/package*.json ./
COPY miniapp/server/package*.json ./server/
# Optional build-only CA bundle for managed HTTPS proxies.
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi && \
    npm ci --no-audit --no-fund && npm ci --prefix server --no-audit --no-fund
COPY miniapp/ ./
RUN npm run build --prefix server && npm prune --prefix server --omit=dev --no-audit --no-fund --offline

FROM node:22-alpine
ENV NODE_ENV=production PORT=8787
WORKDIR /app
COPY --from=build --chown=node:node /app/miniapp/server/dist ./dist
COPY --from=build --chown=node:node /app/miniapp/server/node_modules ./node_modules
COPY --from=build --chown=node:node /app/miniapp/server/package.json ./package.json
RUN mkdir .data && chown node:node .data
EXPOSE 8787
USER node
CMD ["node", "dist/index.js"]
