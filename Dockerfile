# ---- Base image: slim Debian + Python 3.12 (matches local .venv) ----
FROM python:3.12-slim

# ---- OS deps: LightGBM needs the OpenMP runtime (libgomp1) on Linux ----
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# ---- Bring in the uv binary from its official image (pinned to match local uv) ----
COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /uvx /bin/

# ---- Runtime settings ----
# PYTHONUNBUFFERED: stream logs immediately to `docker logs`
# UV_COMPILE_BYTECODE: precompile .pyc for faster container startup
# UV_LINK_MODE=copy: avoid hardlink warnings inside the image
# UV_PYTHON_DOWNLOADS=never: use the image's Python 3.12, never download another
ENV PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never

WORKDIR /app

# ---- Dependency layer (cached until pyproject.toml / uv.lock change) ----
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# ---- Application layer (changes often -> copied last) ----
COPY app/ ./app/
COPY src/__init__.py src/explain.py ./src/
COPY artifacts/ ./artifacts/

EXPOSE 8000

# --no-sync: deps were installed at build time; don't re-resolve at startup
CMD ["uv", "run", "--no-sync", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
