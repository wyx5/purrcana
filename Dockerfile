# 单容器跑全栈：Hono 同时提供 API 与构建后的前端静态文件（见 server/index.ts 末尾的静态托管段落）

FROM node:22-slim AS build
WORKDIR /app

# 先只拷清单，让依赖层能被缓存：改业务代码不会重装依赖
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app

# 运行时用 tsx 直跑 TypeScript，因此需要完整的 node_modules（含开发依赖）
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
# src 不能省：server/lib/draw.ts 在运行时直接 import src/data/tarotCards.ts（牌库是前后端共用的一份）
COPY --from=build /app/src ./src
COPY package.json tsconfig.server.json ./

# SQLite 文件落在挂载卷上，容器重建不丢数据
RUN mkdir -p /app/data
ENV NODE_ENV=production
ENV DB_PATH=/app/data/tarot.db

EXPOSE 8787

CMD ["node", "--experimental-sqlite", "--import", "tsx", "server/index.ts"]
