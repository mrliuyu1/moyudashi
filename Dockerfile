FROM docker.m.daocloud.io/library/node:22-bookworm-slim

WORKDIR /app

# cloudflared 二进制（用于隧道服务，复用同一镜像）
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL -o /usr/local/bin/cloudflared \
    https://gh-proxy.com/https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64 \
 && chmod +x /usr/local/bin/cloudflared \
 && /usr/local/bin/cloudflared --version

# 先只拷贝依赖清单，利用镜像层缓存
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY web/package.json ./web/
RUN npm ci --omit=dev

# 拷贝运行所需产物（构建已在宿主机完成）
COPY server ./server
COPY web/dist ./web/dist

ENV NODE_ENV=development
EXPOSE 3000

CMD ["node", "server/dist/index.js"]
