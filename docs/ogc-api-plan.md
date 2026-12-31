# Plan: the newer OGC APIs

Status: plan of 30 December 2026, with the owner's answers of 31 December. Nothing of this is built yet.

**Goal:** other software can read our map layers and start an electrification scenario through open
standards. First inside TU Delft; municipalities should follow in the near future, for the layers as well as
for the scenarios. The dashboard keeps using WFS, WMS and the present scenario address; none of those change.

| Step | Standard | Where | New container |
|---|---|---|---|
| 1 | OGC API Features | official extension in our GeoServer image | no |
| 2 | OGC API Processes | `congestion-backend`, on its own route for TU Delft only | no |
| 3 | OGC API Tiles | a small separate tile server on the same database | yes |
| 4 | Open to municipalities | access, licences, limits, network | not known yet |

Each step is a separate pull request that can be undone alone. Features goes first: it is an official
module and gives the most for the least work. Processes goes before Tiles, because launching a scenario
is what was asked for, and it needs nothing new on the server. Step 4 opens nothing before the owner says yes
to that step. Steps 1 to 3 are built so that it needs no redesign: addresses that stay the same, and a list of
public layers that is set on purpose.

## 1. Features: the map layers as GeoJSON

- **What:** the extension `ogcapi-features` 3.0.3, the same version as our GeoServer. It is an official
  extension, not a community module.
- **How:** add the zip to `images/geoserver/Dockerfile` at a fixed version with its SHA-256. Do not use
  the download option of the image at start: a restart would then depend on another website.
- **Address:** `/geoserver/rdp/ogc/features/v1`, only for our own workspace `rdp`. This already falls under the
  GeoServer route for TU Delft only, so no route changes. A narrow public route comes only in step 4.
- **Layers:** only those on a list that we set on purpose, kept in this repository. Start from what WFS gives
  today. Every layer on the list must be meant for the public and have a readable title, a source, a year and
  the licence of its source. A test fails if the service shows a layer that is not on the list.
  `solar_panel_layer` is public but not used by the dashboard: keep it or hide it.
- **Settings:** at most 50,000 features per answer (the largest layer has 28,057), read only, and the draft
  parts of the standard stay off. Coordinates in degrees or in the Dutch system (EPSG:28992).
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
- **Address:** `/models/congestion/ogc/`, on its own route: only for the TU Delft network, with the same
  list of addresses as the GeoServer admin, and with its own limit on requests. The present congestion route has
  no such rule, so the new route must win from it; a test checks that.

| Path | Answer |
|---|---|
| `GET /` , `/conformance`, `/api` | what the service is and which parts of the standard it supports |
| `GET /processes`, `/processes/electrification-scenario` | the process, its inputs and its output |
| `POST /processes/electrification-scenario/execution` | runs it and returns the result |
| `GET /jobs/{id}`, `/jobs/{id}/results` | always 404 "no such job": nothing is stored |

- **Inputs:** `postcodes`, `electrified_fraction`, `cop`, `winter`, `region`, `view` and `groups`, with the
  same names and limits as now, such as 1,500 postcodes. `view` stops at `metrics`, see below. Values are given in the request. The standard
  wants an input that is an object to be wrapped, so each group is written as `{"value": {...}}`; the
  description of the process shows this with an example.
- **No inputs by link, on purpose.** The standard also asks that an input can be a link that the server
  fetches (requirement 18, part B). We refuse those with a clear error: our server must never open an
  address that a caller names. So this requirement is not met.
- **Output:** one, `result`: the present JSON answer plus the warnings. For one output the standard returns it directly by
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
- **The end results, as the owner decided:** the default is `metrics`, which gives per station the load after the
  change, the hours above the capacity and the overload. The series per quarter of an hour (`full`) are refused
  here with a clear error, unless the owner asks for them. `SCENARIO_MAX_VIEW` still applies: if it is set lower,
  this service gives less too. At most two runs at once, as now.
- **Delft has no modelled station loads.** There the answer gives the added load and says why there is no more.
- **Warnings are fields of the answer itself.** Whoever uses this does not see our page. With every station load
  the answer says that:
  - it is modelled, not measured
  - it does not agree well enough with the grid operator's figures for decisions
  - no hours above the capacity does not mean that there is room

  The hours and these warnings stand in the same object per station, so a bare 0 cannot be read without them.
  With the added load the answer says that electric backup heating is not included, and that the grid operator's
  figures decide.
- **Oudorp:** these stations keep giving no load, with the reason in the answer.

**Done when**
- without the warnings, the answer equals that of the present address for both cities, both winters and every
  view up to `metrics`; `full` is refused
- a test fails if a station with hours comes without its warnings, or Oudorp without its reason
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
- **Layers:** the same list as for Features, so that both show the same layers.
- **Only tiles:** its own Features part stays closed, so that there is one address for features.
- **Address:** a new route, for example `/tiles`, only for the TU Delft network, with a limit on requests and a
  cache time per layer.
- **Memory:** a limit of 512 MB to start with; measure it on the copy.
- **Keeping it fresh:** views follow the tables by themselves. Check that the layer publisher, which
  replaces tables, does not break or remove the views.

**Done when**
- the features in the tiles equal those of the layer, for a sample of places and zoom levels
- a table outside the list cannot be reached, and the list equals that of Features
- the OGC test suite for Tiles 1.0 passes, or each failure is explained

## 4. Open to municipalities

Municipalities get the layers (Features and Tiles) and the scenario service. To settle first, in this order:

1. **Per layer:** the source, the licence, and whether we may pass the data on. What we may not pass on is left
   out. Do this during step 1, because the answer sets the list of layers.
2. **Access:** open to everyone, or a key per municipality. A key shows who uses what and can be withdrawn. Our
   own page must keep working without one.
3. **Limits on use:** requests per minute and features per answer, tested with several users at once on this
   server, which has little memory left.
4. **Security:** a review of every address that opens, and only those; the admin pages stay closed.
5. **Network:** the site is only reachable inside TU Delft at present. Opening it is up to TU Delft's IT
   department.
6. **What users can rely on:** a contact address, notice before a change, and a page that explains the figures
   and their limits.

**Done when** the owner has said yes to this step, and a test from outside reaches the intended addresses and
nothing else.

## For every step

1. Build and test on a copy, not on the live server.
2. Review of the change, and a look by the server's security session at every new address.
3. Go live after the owner's yes. Compare all layers and pages before and after.
4. No fixed server name in the links inside the answers: use the configured or forwarded name.
5. Way back: the previous image and commit. For Tiles: stop the container.

## Later

The results of a scenario as a map layer. This needs a choice first: results are not stored now, and a
layer has to be stored somewhere.

## Decisions of the owner (31 December 2026)

1. **Users:** inside TU Delft for now. Municipalities in the near future, including the layers through these
   services.
2. **Detail of the scenario service:** the end results, not only the added load. This plan reads that as
   `metrics`: no series per quarter of an hour.

## Sources

- [GeoServer: installing OGC API Features](https://docs.geoserver.org/main/en/user/services/features/install/)
  and [its settings](https://docs.geoserver.org/main/en/user/services/features/config/)
- [GeoServer: OGC API Tiles module](https://docs.geoserver.org/main/en/user/community/ogc-api/tiles/)
- [OGC API Processes, Part 1: Core](https://docs.ogc.org/is/18-062r2/18-062r2.html)
- [tipg](https://github.com/developmentseed/tipg)
- [OGC test suites](https://cite.ogc.org/teamengine/)
