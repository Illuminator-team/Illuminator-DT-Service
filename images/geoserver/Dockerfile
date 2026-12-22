# TEMPORARY. Remove when an official GeoServer image ships with current Ubuntu packages, and
# switch the geo service back to docker.osgeo.org/geoserver@<digest>.
#
# The official 3.0.3 image unchanged, plus the Ubuntu package updates published after it was
# built. GeoServer, Tomcat and Java are not touched: they are not installed through apt.
# docker.osgeo.org/geoserver:3.0.3
FROM docker.osgeo.org/geoserver@sha256:eeae96c4d1d38602bdfe1b97b4a1511564d9666b35a8e254a01da468ea0cd988
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get -y --no-install-recommends upgrade \
    && rm -rf /var/lib/apt/lists/*
