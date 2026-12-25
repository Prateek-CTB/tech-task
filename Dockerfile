# The dashboard with the sample reviews, for an online demo. It doesn't collect new ones.

FROM python:3.13-slim AS data
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY collector collector
COPY data/sample_reviews.csv data/
# The collector's usual database mode needs a folder it can write to, and the demo only reads.
RUN python -m collector import data/sample_reviews.csv \
 && python -c "import sqlite3; print(sqlite3.connect('data/reviews.db').execute('PRAGMA journal_mode=DELETE').fetchone())"

FROM node:22-slim AS build
WORKDIR /app/dashboard
COPY dashboard/package.json dashboard/package-lock.json ./
RUN npm ci
COPY dashboard .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production PORT=10000
WORKDIR /app/dashboard
COPY --from=build /app/dashboard .
COPY --from=data /app/data/reviews.db ../data/reviews.db
USER node
# Refuses to start without a password, so the demo can't be left open by mistake.
CMD ["sh", "-c", ": \"${SITE_PASSWORD:?must be set to the password visitors will use}\" && exec node node_modules/next/dist/bin/next start -H 0.0.0.0"]
