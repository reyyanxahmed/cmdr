# cmdr, headless. The image serves the HTTP API and the desktop UI, and runs
# one-shot prompts through `docker run … cmdr -p "…"`.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm install --no-audit --no-fund
COPY tsconfig.json ./
COPY bin ./bin
COPY src ./src
COPY locales ./locales
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
# git and ripgrep are what the git and grep tools shell out to.
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ripgrep ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/locales ./locales
COPY desktop ./desktop
COPY THIRD_PARTY_NOTICES.md LICENSE ./
RUN useradd --create-home --uid 10001 cmdr
USER cmdr
# The model provider is reached over the network; point it at a host that resolves.
ENV CMDR_[redacted]_URL=http://host.docker.internal:11434
EXPOSE 4141
ENTRYPOINT ["node", "dist/bin/cmdr.js"]
CMD ["serve", "--host", "0.0.0.0", "--port", "4141"]
