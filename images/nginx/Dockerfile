# Official nginx 1.31.11-alpine-slim image plus current Alpine package updates (same Alpine
# release; nginx itself unchanged).
# TEMPORARY: back to nginx@<digest> in docker-compose.yml once an official image ships with
# these updates.
FROM nginx@sha256:4914b6d4001f5e5b0543ff428395c5ed68f636cd0316559d5f510bc2ec07f8ca
RUN apk upgrade --no-cache
