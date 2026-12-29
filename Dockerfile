# estapath-backend: one image for the API and the worker (Node 24 LTS, Q5).

FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# The download cache stays on this computer: a dropped connection continues where it was.
RUN --mount=type=cache,target=/root/.npm npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY config ./config
COPY playbook ./playbook
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json migrate-mongo-config.js ./
COPY config ./config
COPY playbook ./playbook
COPY migrations ./migrations
# Private uploads (receipts) on the container's disk, owned by the app user.
RUN mkdir -p /app/.data/uploads && chown -R node:node /app/.data
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
