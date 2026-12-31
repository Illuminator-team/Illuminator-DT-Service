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

# OGC API Features: the official extension of the same GeoServer version, at a fixed checksum.
# Installed here and not at start, so that a restart does not depend on another website.
ADD --checksum=sha256:002aeff5ea2da987f8ab4de8311a7d7182bb30a3a554a85a97c3b2a65d886e01 \
    https://downloads.sourceforge.net/project/geoserver/GeoServer/3.0.3/extensions/geoserver-3.0.3-ogcapi-features-plugin.zip \
    /tmp/ogcapi-features.zip
# -n: a library that GeoServer already has stays as it is.
RUN unzip -q -n /tmp/ogcapi-features.zip '*.jar' -d "$GEOSERVER_LIB_DIR" \
    && rm /tmp/ogcapi-features.zip \
    && test -f "$GEOSERVER_LIB_DIR/gs-ogcapi-features-3.0.3.jar"
