# Data of an extra region

Makes the postcode map and the address file of a region from open data. Used for Delft.

| Source | Version used for Delft |
|---|---|
| Annual use and number of small connections, [Stedin](https://www.stedin.net/zakelijk/open-data/verbruiksgegevens) (CC BY 4.0 according to data.overheid.nl) | 1 January 2026 |
| Addresses, floor area and use: BAG (PDOK) | December 2026 |
| Postcode areas: CBS PC6 (PDOK) | 2024 |
| Supply areas: [capacity map](https://capaciteitskaart.netbeheernederland.nl/info/algemene-info) of Netbeheer Nederland | 23 December 2026 |

Run in a working folder outside the repository:

```sh
python fetch_bag.py bag.jsonl 4.315 51.955 4.400 52.035
python make_energy_file.py bag.jsonl congestie_pc6.csv TT028_10,TT037_10,TT038_10 energy.csv Stedin=stedin.csv
python make_pc6_map.py energy.csv delft_energy_map.geojson 4.315 51.955 4.400 52.035 congestie_pc6.csv Stedin=stedin.csv
```

The address file is input for `build_scenario_package.py` of congestion-backend; the package goes into
the `scenario-packages` volume. The postcode map goes to `policy-tool-frontend/data/`. The field names
end in `_2023` because the page, the layer and the builder share them with Alkmaar.

**Limits**
- Only small gas connections are known; a shared boiler usually has a large one. The gas of homes is
  1.00 times the CBS figure of 2023 for Delft, but against CBS 2024 only 0.50 times in Voorhof and 0.63
  times in Buitenhof. District heating does not explain the gap, because CBS counts those homes with
  zero gas. Shared boilers probably do: in Gillisbuurt all homes are heated with gas according to CBS,
  while a small connection there uses 136 m3 on average. The municipality confirms gas block heating
  for Poptahof ([answers of 2021](https://www.delft.nl/sites/default/files/2021-09/Vragen-en-antwoorden-stadsgesprek-warmteplan-19-mei-2021.pdf),
  question 12). `compare_buurten.py` makes this comparison per neighbourhood. `check_cbs.py` gives the 1.00;
  it needs a file of the whole municipality, not the three supply areas of the page:

  ```sh
  python make_energy_file.py bag.jsonl congestie_pc6.csv all all.csv Stedin=stedin.csv
  python check_cbs.py all.csv congestie_pc6.csv Delft GM0503
  ```
- A postcode only gets values of its own operator. For Delft that is Stedin; 48 postcodes have no gas
  value and 19 no electricity value.
- A wide postcode range gives the same average to all its postcodes, so the map looks more precise
  than the source is.
- The operators publish connections per postcode or postcode range, not per building. The scripts
  spread them over the addresses, small buildings first.

## Current heating method

`make_heating_map.py` makes `data/<region>_heating.geojson` from the CBS table "Hoofdverwarmingsinstallaties
woningen, 2025" (CC BY 4.0) and the CBS neighbourhood borders of 2025:

```sh
python make_heating_map.py cbs.xlsx GM0503 delft_heating.geojson 4.30 51.95 4.42 52.04
python make_heating_map.py cbs.xlsx GM0361 alkmaar_heating.geojson 4.65 52.50 4.95 52.72
```

## Average use per connection in Alkmaar

`set_alkmaar_values.py` puts the gas and electricity averages in `data/alkmaar_energy_map.geojson`. The first map
counted addresses without gas as zero use. Now the gas value is the average per gas connection, equal to the value
of the scenario for every postcode. 0 means no gas connection (181 postcodes); empty means not published.

`update_alkmaar_energy.py` brings the address file and the map to 1 January 2026. It also writes
`data/alkmaar_energy_rows.json`: the postcodes whose average comes from a range or from fewer than 20 connections.

```sh
python update_alkmaar_energy.py energy-2023.csv liander-use-2026.csv liander-feed-in-2026.csv stedin-2026.csv \
  alkmaar_energy_map.geojson energy-2026.csv alkmaar_energy_rows.json alkmaar-2026-1
```

- Sources: Liander open data on small connections, use and feed-in, 1 January 2026 (credit: "Liander" and the year;
  Liander keeps its database right), and Stedin, same date (CC BY 4.0).
- The totals are 0.5% (connections) and 0.8% (gas) below the rows used; the script stops above 1% and 1.5%. Another 67
  connections are in ranges that no postcode uses.
- The name of the package is in `regions.js`, `docker-compose.yml`, the layer manifest and the rows file. A test keeps
  them equal, because the notes on the page are only true for that package.

### Check with CBS

The operators publish the standard use: the use in a year with normal weather. CBS publishes the use of one real year, which it
calculates back [with the same profile fractions](https://www.cbs.nl/nl-nl/longread/discussion-papers/2025/verbeterd-inzicht-in-energieverbruik-van-woningen-met-slimme-metergegevens/2-energieleveringen-vanuit-het-car-c-arm).
So both must be in the weather of the same year:

    ratio = gas of homes in our data x share of the year / (CBS average gas use x CBS number of homes)

The share is the sum of the official gas profile G1A over the year, with the effective temperatures of KNMI
(`heat_shape` in the `electrification` package):

| Profile | Weather 2023 | Weather 2024 | Weather 2025 |
|---|---|---|---|
| 2023 | 0.901 | 0.868 | 0.887 |
| 2024 | 0.889 | 0.852 | 0.868 |
| 2025 | 0.888 | 0.849 | 0.866 |

- Alkmaar, data of 2026: 1.02 (2023), 0.99 to 1.01 (2024) and 1.02 to 1.05 (2025), with the profile of the year itself
  and with that of 2023, which the scenario uses.
- Voorhof and Buitenhof, against CBS 2024 per neighbourhood (`compare_buurten.py`): 0.502 and 0.631 before the
  weather, so 57% and 46% below CBS with the share 0.852.
- The profiles of 2024 and 2025 use semicolons, and that of 2024 has ISO dates; `electrification` reads the
  layout of 2023.

## Energy profiles per neighbourhood

`make_profiles.py` makes `data/profiles/<region>/` from the open data product "Energiegebiedsprofielen" of the
Dutch grid operators (published November 2026), found on the data portal of Partners in Energie. It needs
`pyarrow` and `numpy`; the two source files are 4.9 GB and 0.9 GB.

```sh
python make_profiles.py electricity.parquet gas.parquet Delft delft_heating.geojson profiles/delft
python make_profiles.py electricity.parquet gas.parquet Alkmaar alkmaar_heating.geojson profiles/alkmaar
```

- The terms of the portal allow copying and distribution with the credit that the page shows: "gezamenlijke
  netbeheerders", the year, and that they keep their database right. A link to the portal needs written
  permission, so the page has none.
- Large connections are measured. Small connections are calculated from their standard yearly use.
- Electricity runs from November 2025 to October 2026 and gas from October 2025 to September 2026. The source
  labels the times as UTC, but they jump at the clock changes: they are Dutch local time.
- Empty values are not published. Four neighbourhoods in Delft together have 280 hours with gas below zero;
  they are kept.

## Large use and large generation

`make_large_users.py` makes `data/alkmaar_large_users.json`: per neighbourhood the electricity of all connections
(the energy profiles) minus that of the small connections, and the supply areas of its postcodes.

```sh
python make_large_users.py profiles/alkmaar/index.json verbruiksdata-kv-2026.csv terugleverdata-kv-2026.csv \
  Pc6hnrGwb_2025.zip congestie_pc6.csv alkmaar_large_sites.json alkmaar_large_users.json
```

- The two Liander files are the open data of small connections, standard annual use on 1 January 2026. The zip is
  the CBS key of postcodes and house numbers of 2025. `congestie_pc6.csv` is the capacity map,
  downloaded on 23 December 2026. The grid layer and the scenario still use the edition of 20 September.
- Check: in neighbourhoods with only homes almost nothing is left, for use and for feed-in.
- A rest below 15% of the small connections or below 100 MWh is written as 0 and shown as "little or none".
- `alkmaar_large_sites.json` is collected by hand from public sources, with a source per place. It is not complete.
  The transformer rooms come from the station function in the open grid data of Liander.

## Neighbourhoods

`make_neighbourhoods.py` makes `alkmaar_neighbourhoods.json` and `delft_neighbourhoods.json`, the CBS neighbourhoods with
their postcodes for view D of the scenario:

```sh
python make_neighbourhoods.py pc6hnr20260801_gwb.zip 0361 alkmaar_neighbourhoods.json 2024-cbs-pc6huisnr20240801_buurt.zip
```

Source: CBS, [edition 2026](https://www.cbs.nl/nl-nl/maatwerk/2026/38/buurt-wijk-en-gemeente-2026-voor-postcode-huisnummer)
(CC BY 4.0). The edition of 2024 only adds postcodes that no longer exist but are still in the energy data. 1813BN and
1822KM are in neither; the page names them when they are selected.
