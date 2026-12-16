# LifeSilo as one container: the server and the built interface on port 4820, the household
# record in /data. Build: docker build -t lifesilo .  Run: see compose.yaml or the README.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/ui/package.json packages/ui/
RUN npm ci
COPY packages packages
RUN npm run build

FROM node:22-alpine
RUN apk add --no-cache su-exec
ENV NODE_ENV=production \
    LIFESILO_HOST=0.0.0.0 \
    LIFESILO_PORT=4820 \
    LIFESILO_DATA=/data
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/ui/package.json packages/ui/
RUN npm ci --omit=dev && npm cache clean --force
COPY packages/core/src packages/core/src
COPY packages/server/src packages/server/src
COPY --from=build /app/packages/ui/dist packages/ui/dist
COPY docker-entrypoint.sh /usr/local/bin/
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 4820
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD wget -qO /dev/null http://127.0.0.1:4820/api/health || exit 1
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node_modules/.bin/tsx", "packages/server/src/main.ts"]
