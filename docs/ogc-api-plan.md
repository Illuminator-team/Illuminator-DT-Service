# Plan: the newer OGC APIs

Status: proposal of 30 December 2026. Nothing of this is built yet.

**Goal:** other software can read our map layers and start an electrification scenario through open
standards. The dashboard keeps using WFS, WMS and the present scenario address; none of those change.

| Step | Standard | Where | New container |
|---|---|---|---|
| 1 | OGC API Features | official extension in our GeoServer image | no |
| 2 | OGC API Processes | `congestion-backend` | no |
| 3 | OGC API Tiles | a small separate tile server on the same database | yes |

Each step is a separate pull request that can be undone alone. Features goes first: it is an official
module and gives the most for the least work. Processes goes before Tiles, because launching a scenario
is what was asked for, and it needs nothing new on the server.

## 1. Features: the map layers as GeoJSON

- **What:** the extension `ogcapi-features` 3.0.3, the same version as our GeoServer. It is an official
  extension, not a community module.
- **How:** add the zip to `images/geoserver/Dockerfile` at a fixed version with its SHA-256. Do not use
  the download option of the image at start: a restart would then depend on another website.
- **Address:** `/geoserver/rdp/ogc/features/v1`, only for our own workspace `rdp`.
- **Layers:** the same as WFS gives today. First check that list: every layer must be meant for the
  public and have a readable title, a source and a year. `solar_panel_layer` is public but not used by
  the dashboard: keep it or hide it.
- **Settings:** a maximum number of features per answer, read only, and the draft parts of the standard
  stay off.
- **Memory:** little is expected, since it runs in the present GeoServer (1.6 GB in use). Measure it on
  the copy.
- **Main risk:** it needs a new GeoServer image and a restart, and a restart of the live GeoServer with
  our data folder has not been tried yet. So first a full start on a copy of that folder.

**Done when**
- every layer has the same number of features and the same values as through WFS
- all WFS and WMS answers of the dashboard are the same as before
- the OGC test suite for Features 1.0 passes, or each failure is explained
- the admin pages stay as closed as they are now

## 2. Processes: launch an electrification scenario

- **What:** OGC API Processes, Part 1: Core 1.0 (OGC 18-062r2) in `congestion-backend`, with one
  process: `electrification-scenario`. It calls the same function as the present address, so the
  answers cannot differ.
- **Address:** `/models/congestion/ogc/`, behind the present route and its limit of 60 requests per
  minute. No new route is needed.

| Path | Answer |
|---|---|
| `GET /` , `/conformance`, `/api` | what the service is and which parts of the standard it supports |
| `GET /processes`, `/processes/electrification-scenario` | the process, its inputs and its output |
| `POST /processes/electrification-scenario/execution` | runs it and returns the result |
| `GET /jobs/{id}`, `/jobs/{id}/results` | always 404 "no such job": nothing is stored |

- **Inputs:** `postcodes`, `electrified_fraction`, `cop`, `winter`, `region`, `view` and `groups`, with the
  same names and limits as now, such as 1,500 postcodes. Values are given in the request. The standard
  wants an input that is an object to be wrapped, so each group is written as `{"value": {...}}`; the
  description of the process shows this with an example.
- **No inputs by link, on purpose.** The standard also asks that an input can be a link that the server
  fetches (requirement 18, part B). We refuse those with a clear error: our server must never open an
  address that a caller names. So this requirement is not met.
- **Output:** one, `result`: the present JSON answer. For one output the standard returns it directly by
  default, or inside a document if the client asks for that.
- **Only direct answers.** The largest run, 1,500 postcodes in full detail, took 0.3 seconds in a test.
  The standard allows a process that only runs synchronously, so no queue, no storage and no job list
  are needed.
- **What `/conformance` says:** only what we fully meet, because programs read that list and not our
  description. Since inputs by link are refused, Core is not in it. Every other part of this standard
  builds on Core (process description, JSON, OpenAPI), so for now the list names no part of Processes. The
  description says that all of Core works except inputs by link.
- **Test this with real clients before going live.** If a client does not recognise the service without
  Core, decide again with that result. A possible way out is to accept only links that hold the value
  itself (`data:` links): then nothing is fetched. Whether that is enough for the requirement is not clear.
- **Same rules as the dashboard:** at most two runs at once, and never more detail than
  `SCENARIO_MAX_VIEW`. The default is `added_load`. Whether more detail is allowed here is question 3.
- **Warnings go along.** Whoever uses this does not see our page. The description of the process and the
  answer say that station loads are modelled, not measured; that they do not agree well enough with the
  grid operator's figures for decisions; and that no hours above the capacity does not mean that there
  is room. The Oudorp stations keep giving no load.

**Done when**
- the answer equals that of the present address for both cities, all views and both winters
- refused requests give the error form of the standard, with the same reasons as now
- at least two existing clients have been tried, with the result written down
- groups work in the wrapped form, and an input by link is refused without any request going out
- the OGC test suite for Processes 1.0 passes, except for inputs by link; any other failure is explained

GeoServer also has a module for Processes. It is not used: it is a community module, it would run our
calculation in a second place, and it brings general processes that we do not want to open up.

## 3. Tiles: the layers in small pieces

Tiles make large layers fast: a client loads only the part of the map in view.

| | GeoServer module `ogcapi-tiles` | Separate server: `tipg` |
|---|---|---|
| Standard | an early draft, says its own documentation | lists Tiles Part 1: Core as supported |
| Release for GeoServer 3.0.3 | no, only test builds of 3.0.4 | own releases, latest 1.7.0 of December 2026 |
| Status | community module | maintained by Development Seed |
| Extra container | no | yes, small Python service |
| Risk for the present map | runs inside the live GeoServer | none: separate, can be stopped |

**Choice: `tipg`.** It follows the final standard and cannot disturb the present map. Two other known tile
servers, Martin and pg_tileserv, do not mention OGC in their README; pg_tileserv has had no
release since February 2024.

- **Access to the database:** its own user that can only read, and only a separate schema with views of the
  public layers. By default such a server shows every table it can see, so the database must set the limit,
  not only the settings of the server.
- **Only tiles:** its own Features part stays closed, so that there is one address for features.
- **Address:** a new route, for example `/tiles`, with a limit on requests and a cache time per layer.
- **Memory:** a limit of 512 MB to start with; measure it on the copy.
- **Keeping it fresh:** views follow the tables by themselves. Check that the layer publisher, which
  replaces tables, does not break or remove the views.

**Done when**
- the features in the tiles equal those of the layer, for a sample of places and zoom levels
- a table outside the list cannot be reached
- the OGC test suite for Tiles 1.0 passes, or each failure is explained

## For every step

1. Build and test on a copy, not on the live server.
2. Review of the change, and a look by the server's security session at every new address.
3. Go live after the owner's yes. Compare all layers and pages before and after.
4. Way back: the previous image and commit. For Tiles: stop the container.

## Later

The results of a scenario as a map layer. This needs a choice first: results are not stored now, and a
layer has to be stored somewhere.

## Questions for the owner

1. Is the order Features, Processes, Tiles right?
2. The site is only reachable inside TU Delft at present. Who should use these addresses, and do they
   have to work from outside?
3. May the process give modelled station loads (`metrics` and `full`), or only the added load? Proposal:
   only the added load at first, because other software may drop our warnings.

## Sources

- [GeoServer: installing OGC API Features](https://docs.geoserver.org/main/en/user/services/features/install/)
  and [its settings](https://docs.geoserver.org/main/en/user/services/features/config/)
- [GeoServer: OGC API Tiles module](https://docs.geoserver.org/main/en/user/community/ogc-api/tiles/)
- [OGC API Processes, Part 1: Core](https://docs.ogc.org/is/18-062r2/18-062r2.html)
- [tipg](https://github.com/developmentseed/tipg)
- [OGC test suites](https://cite.ogc.org/teamengine/)
