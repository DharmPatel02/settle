# syntax=docker/dockerfile:1
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Static files served by nginx, which also proxies /api/* to the services.
FROM nginxinc/nginx-unprivileged:1.29-alpine
USER root
RUN rm /etc/nginx/conf.d/default.conf
# Numeric, so Kubernetes can verify runAsNonRoot without reading /etc/passwd.
USER 101:101
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 \
    PAYMENTS_API_UPSTREAM=http://payments-api:8000 \
    WEBHOOK_SERVICE_UPSTREAM=http://webhook-service:8001
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1:8080/healthz || exit 1
