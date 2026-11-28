# syntax=docker/dockerfile:1

# Etapa de construcción: dependencias completas y compilación de Next.js.
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Fija el AutoScript oficial de AutoFirma (blob verificado) y compila.
RUN node scripts/install-autofirma-script.mjs \
 && npm run build

# Etapa de ejecución: solo dependencias de producción, usuario sin privilegios y sin secretos.
FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 1001 nextjs \
 && useradd --uid 1001 --gid 1001 --create-home --shell /usr/sbin/nologin nextjs
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
 && npm cache clean --force
COPY --chown=1001:1001 --from=build /app/.next ./.next
COPY --chown=1001:1001 --from=build /app/public ./public
COPY --chown=1001:1001 --from=build /app/db ./db
COPY --chown=1001:1001 --from=build /app/next.config.ts ./next.config.ts
# next.config.ts importa esta constante y el servicio de PDF lee las fuentes del disco en ejecución.
COPY --chown=1001:1001 --from=build /app/src/assets ./src/assets
COPY --chown=1001:1001 --from=build /app/src/lib/types/domain.ts ./src/lib/types/domain.ts
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["sh", "-c", "node db/migrate.mjs && npm run start"]
