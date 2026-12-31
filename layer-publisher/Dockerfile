FROM python:3.11-slim

# OS security updates on top of the base image.
RUN apt-get update \
    && apt-get -y --no-install-recommends upgrade \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip setuptools \
    && pip install --no-cache-dir -r requirements.txt \
    && pip uninstall -y pip setuptools wheel \
    && rm -rf /root/.cache

COPY main.py publication_scope.py pc6.py pv.py grid.py grid_postgis.py wind.py wind_postgis.py heat.py heat_postgis.py ev.py ev_postgis.py consumption.py model_postgis.py postgis_sql.py reader_role.py layer_text.py layer-manifest.json ./

CMD ["python", "main.py"]
