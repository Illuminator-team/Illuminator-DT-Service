# Official redis 7.2.17-alpine image (build of 2026-11-09) plus current Alpine package updates
# (same Alpine release; Redis itself unchanged).
# TEMPORARY: back to redis@<digest> in docker-compose.yml once an official image ships with
# these updates.
FROM redis@sha256:82403a0812a51faf6779f8d0dbe25ea85279ec7d49d24a3c78a65e9d8a87fa5f
RUN apk upgrade --no-cache
