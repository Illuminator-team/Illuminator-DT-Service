# RDP with WFS Geoserver API

A proof of concept WFS API implementation of the Rapid Deployment Platform.

## About

This repository is based on the step-by-step tutorial for the [Rapid Deployment Platform](https://ait-rdp.github.io/).

## Prerequisites

You need to have [Docker](https://docs.docker.com/) and [Docker Compose](https://docs.docker.com/compose/) installed.

The pinned PV, Liander Grid, Wind, Heat, and EV model images are private GitHub Container Registry packages. Before
a local first start, authenticate Docker with a separately managed GitHub token
limited to `read:packages`; do not store that token in this repository:

```shell
echo "$GHCR_TOKEN" | docker login ghcr.io --username <github-user> --password-stdin
```

The integration workflow reads the equivalent pull-only credential from the
encrypted `JORT_PRIVATE_DOCKER_IMAGES` GitHub Actions repository secret.
The same secret is the shared pull credential for future private model images
that the `JortGroen` account can read; one GHCR login can authenticate all such
pulls in the Illuminator workflow. The secret is scoped to this repository and
does not publish images from the individual model repositories.

## Usage

Create a local `.env` from `.env.example`, replace every `change-me` value, and
set `PATH_TO_CERT_FILE` and `PATH_TO_KEY_FILE` to a TLS certificate and key.
The files are ignored by Git.

Start the local stack with isolated GeoServer and Illuminator output volumes:

```shell
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build
```

The first start pulls the PV, Grid, Wind, Heat, and EV models by their verified immutable GHCR
digests. PV runs its one-shot public-source initializer, which can download
substantial source data and take more than ten minutes; the `pv-raw-cache`
volume is reused on later starts. Grid runs the same model-owned
`north-holland-towns` source initializer used by the production Compose path,
covering the network from Alkmaar through Schagen, and persists its prepared
cache in `grid-model-data`. Before Grid initialization, a private data-only
bootstrap installs the checksum-bound Alkmaar CBS buurt-to-PC6 crosswalk and
authoritative CBS 2024 PC6 geometry into `grid-crosswalk-data` without network
access. The first full initialization can take multiple
hours. Compatible real-source caches are reused on later starts before any
source download; use the model initializer's explicit `--force` option when a
fresh Liander source rebuild is intended.

The local override initializes Wind from the model-owned four-turbine Alkmaar
fixture. Heat uses the same bounded real-source initializer locally and in
production, persisting the model outputs in `heat-model-data`. CI alone replaces
Heat with its deterministic six-layer fixture lane.
The EV API serves the 584 public charging locations in the municipality of Alkmaar (register of 23 December 2026) and writes
generated run outputs to `ev-generated-outputs`.

When publisher code changes for only one established model, its startup work can
be limited without rescanning unchanged large layers. For example, this rebuilds
the publisher, republishes only Heat at startup, and then resumes monitoring all
models for later changes:

```powershell
$env:PUBLISH_MODELS = "heat"
docker compose `
  -f docker-compose.yml `
  -f docker-compose.local.yml `
  up -d --build --force-recreate layer-publisher
Remove-Item Env:PUBLISH_MODELS
```

Valid comma-separated values are `pc6`, `pv`, `grid`, `wind`, `heat`, `ev`, and
`consumption`. Leaving `PUBLISH_MODELS` unset, or setting it to `all`, preserves
the full startup publication. Use the full default after a database or GeoServer
reset, and for release acceptance; a scoped startup assumes every omitted layer
is already published and unchanged.

To attach an existing verified real-source cache instead of initializing a new
one, select its Docker volume explicitly:

```powershell
$env:GRID_MODEL_DATA_VOLUME = "grid_grid-model-data-v202"
docker compose -f docker-compose.yml -f docker-compose.local.yml -f docker-compose.full-grid.yml up -d --build
```

`docker-compose.local.yml` never enables fixture mode. The acceptance fixture
is isolated in `docker-compose.ci.yml` and must only be added deliberately for
CI or contract testing; using that override replaces the active Grid view with
the small deterministic test area.

CI adds `docker-compose.ci.yml` to replace only the Grid initializer and
publisher selection with checked-in deterministic fixtures. Its orchestration
Grid cache contains both the Consumption `1483AA` and PV `BU03610709` accepted
paths, so one API instance exercises both model flows:

```shell
docker compose -f docker-compose.yml -f docker-compose.local.yml -f docker-compose.ci.yml up -d --build
```

The CI smoke check must likewise declare fixture mode explicitly:

```shell
python tests/smoke_stack.py --base-url http://127.0.0.1 --expected-grid-data-mode fixture --expected-heat-data-mode fixture
```

Local endpoints:

- dashboard: http://illuminator.localhost/dashboard/ (Alkmaar) and http://illuminator.localhost/Delft/
- GeoServer: http://illuminator.localhost/geoserver/web/
- PV model API: http://illuminator.localhost/models/pv/docs
- Grid model API: http://illuminator.localhost/models/grid/docs
- Wind model API: http://illuminator.localhost/models/wind/docs
- Heat model API: http://illuminator.localhost/models/heat/docs
- EV model API: http://illuminator.localhost/models/ev/docs
- Grafana: http://illuminator.localhost/grafana/
- Traefik dashboard: http://localhost:8080/dashboard/

The local override uses HTTP so development does not depend on trusting a
self-signed certificate. `localhost` and `127.0.0.1` are also accepted, but
`illuminator.localhost` avoids previously cached HTTPS redirects. The dashboard
loads `rdp:policy_tool_pc6_energy` from GeoServer
WFS and automatically falls back to the checked-in GeoJSON if WFS is
temporarily unavailable. The independent `rdp:pv_capacity` layer is loaded
from GeoServer WFS without substituting consumption data when it is unavailable.

Transformer profile inspection uses a persisted fixed-year baseline. See
[`docs/transformer-profile-baseline.md`](docs/transformer-profile-baseline.md)
for its aggregation behavior, cache lifecycle, and temporary 2023/2024 calendar
alignment limitation.
The Grid view loads `rdp:grid_lines`, `rdp:grid_transformers`, and
`rdp:grid_lv_mv_transformer_reach` from GeoServer WFS. Its checkboxes
independently control every voltage tier, both transformer types, and the LV/MV
PC6 share map. `rdp:grid_mv_hv_transformer_reach` is still published but not on
the page: the grid model cannot tell which station feeds a postcode, and it often
named another station than the capaciteitskaart. A PC6 for which Grid could not determine a station is shown
grey and dashed. A separate checkbox adds `rdp:grid_capacity_limits`, the EDSN
capaciteitskaart: each PC6 is coloured by its voedingsgebied when withdrawal and
injection share one, and its panel shows the transport capacity, queue and
expected year solved per direction. Selecting a grid feature changes only the
details tab, so the scenario keeps its postcodes and result.

Grid is built from the retained 18 Aug 2026 Liander snapshot
(`/data/sources/liander-north-holland-towns.gpkg` in `grid-model-data`):
since 2026-11-08 Liander's public service lacks the station attributes Grid
needs, so a live region fetch would build a grid without MV/HV roots. The
capaciteitskaart is read from the stored document
`/data/sources/capaciteitskaart.json`, so starting the stack never depends on
EDSN. To pick up a new EDSN publication (Grid keeps every version):

```bash
docker compose stop grid-api
docker compose --profile maintenance run --rm grid-capacity-refresh
docker compose up -d grid-api && docker compose restart layer-publisher
```

The snapshot cannot be downloaded again, so keep a copy outside the volume
(sha256 `e7c9d609ffa4d1ae99e110e7421943ce7bbbf7e191462f64eb6490ca8fdcac7b`).
A fresh `grid-model-data` volume gets it from that copy before the first start:

```bash
docker run --rm -v /path/to/snapshot-dir:/b:ro -v illuminator-dev_grid-model-data:/d alpine:3 \
  sh -c 'mkdir -p /d/sources && cp /b/liander-north-holland-towns.gpkg /d/sources/ && chown -R 10001:10001 /d/sources'
```

Without the snapshot `grid-init` stops with a `FileNotFoundError`. Grid is an
optional dependency, so the other models, `layer-publisher` and the policy API
still start; the publisher retries Grid on every monitor tick.

Grid and congestion are pinned as a pair (congestion accepts Grid contract
2.9.0 at a named Grid commit); upgrade and roll them back together.

Normal local initialization passes the crosswalk bootstrap's
`alkmaar-cbs-postcode6-2024.geojson` as Grid's authoritative PC6 geometry and
`alkmaar-buurt-pc6-2025.json` as the BAG-weighted buurt crosswalk. The reach
layers cover that Alkmaar PC6 inventory while grid components extend through
Schagen. Grid reports the known missing `1812RW` geometry as typed source
coverage unavailability and never redistributes its retained weight.

After the full local initializer and publisher have completed, verify that the
published topology extends through Schagen and that both reach layers preserve
matching PC6 coverage and valid transformer shares:

```shell
python tests/check_full_grid.py --base-url http://127.0.0.1
```

The check requires real-source mode, all three voltage levels, the eight named
MV/HV roots of the 18 Aug snapshot build (grid 9148f09 and later), northern grid geometry, and consistent LV/MV
and MV/HV PC6 shares for assigned PC6 (unavailable MV/HV rows are coverage gaps).

The independent `rdp:public_wind_turbines` point layer exposes published nameplate
capacity, provisional generation summaries, and model-owned
`datacompleetheid`; selecting it also leaves the scenario controls in place.
The Heat evidence selector exposes six separate GeoServer layers for reported
neighbourhood consumers, inferred PC6 consumers, registered developments,
documented actual sources, documented large consumers, and potential sources.
These evidence classes stay separate and selecting any of them leaves the
scenario controls in place.
The independent `rdp:public_ev_chargers` point layer exposes charger and
connector details, modelled annual demand/peak summaries, PT15M profile
availability, and model-owned `datacompleetheid`; the congestion controls remain
available when it is selected.

Run the PC6, PV, Grid, Wind, Heat, and EV publication contracts and frontend layer-adapter tests:

```shell
python -m unittest discover -s tests -p "test_*.py"
node --check policy-tool-frontend/script.js
node --check policy-tool-frontend/electrification-panel.js
node --test tests/map-data.test.js tests/electrification-scenario.test.js
```

With the stack running, execute the integrated smoke test:

```shell
python tests/smoke_stack.py --base-url http://127.0.0.1
```

## Production Release

Promotion from `dev` to `main` and deployment to the TU Delft server are
separate, owner-approved actions. Follow the
[RDP deployment runbook](docs/rdp-deployment-runbook.md) to validate the exact
production Compose configuration, back up the current deployment, run the
real-source acceptance checks, and preserve a rollback path. The workflow never
deploys automatically.

On the server, GeoServer's web admin, REST API, login and GeoWebCache paths are
reachable only from the TU Delft network (130.161.0.0/16, 131.180.0.0/16,
145.94.0.0/16). The OGC endpoints the dashboard and GIS clients use
(`/geoserver/ows`, `/geoserver/wfs`, `/geoserver/wms` and the same under
`/geoserver/rdp/`) stay public and are always served anonymously.
`/policy-api` accepts at most 60 requests a minute per client address (bursts
up to 30). The local override allows loopback and private addresses, so the
local GeoServer endpoints above work unchanged.

## Documentation

- [Future model integration plan](docs/model-integration-plan.md)
- [Model developer integration guide](docs/model-developer-integration-guide.md)
- [PV integration lessons learned](docs/pv-integration-lessons-learned.md)
- [RDP deployment runbook](docs/rdp-deployment-runbook.md)
- [Wind turbine integration](docs/wind-integration.md)
- [Heat network integration](docs/heat-integration.md)
