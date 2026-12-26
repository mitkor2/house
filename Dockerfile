# One image for the web app and the worker (the worker needs Chromium for PDF).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY --from=build /app /app
RUN npx playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
RUN mkdir -p .data && chown node:node .data
USER node
EXPOSE 3000
CMD ["npm", "start"]
