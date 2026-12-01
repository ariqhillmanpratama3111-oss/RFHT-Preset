FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=3001 \
    RFHT_MEDIA_DATA=/data \
    REMOTION_CONCURRENCY=1 \
    REMOTION_MAX_DURATION=60

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    fonts-dejavu-core \
    fonts-noto-color-emoji \
    fonts-liberation \
    libnss3 \
    libnspr4 \
    libxss1 \
    libcairo2 \
    libx11-xcb1 \
    libxcb-dri3-0 \
    libdbus-1-3 \
    libatk1.0-0 \
    libgbm-dev \
    libasound2 \
    libxrandr2 \
    libxkbcommon-dev \
    libxfixes3 \
    libxcomposite1 \
    libxdamage1 \
    libatk-bridge2.0-0 \
    libgtk-3-0 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libcups2 \
    libdrm2 \
    libgbm1 \
    libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs ./
COPY src ./src
COPY public ./public
RUN mkdir -p /data/jobs /tmp/rfht-remotion && npx remotion browser ensure

EXPOSE 3001
CMD ["npm", "start"]
