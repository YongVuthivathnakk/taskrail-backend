FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm exec prisma generate && pnpm build
RUN pnpm prune --prod

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
# npm, npx and corepack are not needed at runtime (the container only runs `node dist/main`).
# Removing them makes the image smaller and drops their CVEs from the Trivy scan.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
# The same image also runs the migrations (the <name>-migrate job in Compose): prisma needs its config.
COPY --from=build /app/prisma.config.ts ./
USER app
EXPOSE 3000
CMD ["node", "dist/main"]
