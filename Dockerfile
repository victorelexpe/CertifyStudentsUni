# La aplicación compilada y los comandos de administración. Sin claves ni datos: llegan al arrancar.
FROM node:22-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS compilar
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx next build && rm -rf .next/cache

FROM base AS dependencias
COPY package.json package-lock.json ./
# El compilador de Next y sharp no se usan al servir: las páginas ya están hechas.
RUN npm ci --omit=dev --no-audit --no-fund && rm -rf node_modules/@next/swc-* node_modules/@img

FROM base
ENV NODE_ENV=production PORT=3001 CREDENTIAL_KEY_FILE=/datos/credenciales.pem
COPY --from=dependencias /app/node_modules ./node_modules
COPY --from=compilar /app/.next ./.next
COPY package.json next.config.mjs tsconfig.json ./
COPY src ./src
COPY public ./public
COPY assets ./assets
COPY scripts ./scripts
COPY despliegue ./despliegue
# El nombre con el que se publica la imagen: lo usa la instalación que sale de ella.
ARG IMAGEN=certificados:local
RUN echo "$IMAGEN" > despliegue/imagen && mkdir -p /datos .next/cache && chown node:node /datos .next/cache
USER node
VOLUME /datos
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=8s --start-period=40s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "node_modules/next/dist/bin/next", "start"]
