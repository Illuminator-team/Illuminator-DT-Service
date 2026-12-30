# Official Grafana 13.0.16 OSS image plus current Alpine package updates (same Alpine release;
# Grafana itself unchanged).
# TEMPORARY: back to grafana/grafana@<digest> in docker-compose.yml once an official image ships
# with these updates.
FROM grafana/grafana@sha256:5cf32674cdaa0bea5946ed2cfa4aa99ed7dc14e1665f365d6b45828e1c3d6e29
USER root
RUN apk upgrade --no-cache
USER 472
