# ---------- 1. build the React client ----------
FROM node:22-alpine AS client
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --workspace client --include-workspace-root=false
COPY client client
RUN npm run build --workspace client

# ---------- 2. runtime: API and/or worker ----------
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --workspace server --omit=dev --include-workspace-root=false && npm cache clean --force
COPY server server
COPY --from=client /app/client/dist client/dist

USER node
EXPOSE 4000
# PROCESS_ROLE=api | worker | all decides what this container runs.
CMD ["node", "server/src/index.js"]
