# One image for the web app and the worker (the worker needs Chromium for PDF).
# One stage: Prisma picks its engine by the OpenSSL it finds, so it must install and run on the same system.
# Packages and Chromium come before the code, so an update rebuilds and stores only the app.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci && npm cache clean --force
RUN npx playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npx prisma generate && npm run build && rm -rf .next/cache && mkdir -p .data && chown node:node .data
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npm", "start"]
