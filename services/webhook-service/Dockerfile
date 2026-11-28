# syntax=docker/dockerfile:1
# The same image runs the API, the workers (python -m ...) and migrations (alembic upgrade head).
FROM python:3.14-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.13.4 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_DEV=1 UV_PYTHON_DOWNLOADS=never
WORKDIR /app
# Dependencies first, in their own cached layer: a code change does not reinstall them.
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-install-project
COPY src ./src
# --no-editable installs the package into the virtualenv, so the runtime image needs no src/.
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-editable

# Runtime: no uv, no build cache, no tests; only the virtualenv and the files it reads.
FROM python:3.14-slim
RUN useradd --create-home --uid 10001 app
WORKDIR /app
COPY --from=build --chown=app:app /app/.venv /app/.venv
COPY --chown=app:app alembic.ini ./alembic.ini
COPY --chown=app:app migrations ./migrations
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
# Numeric, so Kubernetes can verify runAsNonRoot without reading /etc/passwd.
USER 10001:10001
EXPOSE 8001
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health/live', timeout=2)"]
CMD ["uvicorn", "webhook_service.main:app", "--host", "0.0.0.0", "--port", "8001"]
