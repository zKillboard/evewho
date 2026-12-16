FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
USER node
ENV BASEPATH=/app/ PORT=3002 MYSQL_LOAD=true REDIS_LOAD=true
CMD ["node", "bin/www.js"]
