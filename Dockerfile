FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY client ./client
RUN npm --prefix client ci && npm --prefix client run build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/client/dist ./client/dist
COPY package*.json ./
COPY server ./server
COPY config ./config
VOLUME /app/data
EXPOSE 3000
CMD ["node", "server/src/index.js"]
