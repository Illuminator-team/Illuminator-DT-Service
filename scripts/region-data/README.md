# Data of an extra region

Makes the postcode map and the address file of a region from open data. Used for Delft.

| Source | Version used for Delft |
|---|---|
| Annual use and number of small connections, [Stedin](https://www.stedin.net/zakelijk/open-data/verbruiksgegevens) (CC BY 4.0 according to data.overheid.nl) | 1 January 2026 |
| The same, [Westland Infra](https://westlandinfra.nl/over-westland-infra/duurzaamheid-innovaties/open-data/) | 1 January 2026 |
| Addresses, floor area and use: BAG (PDOK) | December 2026 |
| Postcode areas: CBS PC6 (PDOK) | 2024 |
| Supply areas: [capacity map](https://capaciteitskaart.netbeheernederland.nl/info/algemene-info) of Netbeheer Nederland | 23 December 2026 |

Run in a working folder outside the repository:

```sh
python fetch_bag.py bag.jsonl 4.315 51.955 4.400 52.035
python make_energy_file.py bag.jsonl congestie_pc6.csv TT028_10,TT037_10,TT038_10 energy.csv stedin.csv westland.csv
python make_pc6_map.py energy.csv delft_energy_map.geojson 4.315 51.955 4.400 52.035 stedin.csv westland.csv
```

The address file is input for `build_scenario_package.py` of congestion-backend; the package goes into
the `scenario-packages` volume. The postcode map goes to `policy-tool-frontend/data/`. The field names
end in `_2023` because the page, the layer and the builder share them with Alkmaar.

**Limits**
- Only small gas connections are known. Homes with a shared boiler or district heating are missing.
  In Delft as a whole the gas of homes is 1.02 times the CBS figure of 2023, but in Voorhof 0.49 and
  in Buitenhof 0.65 times.
- The operators publish connections per postcode or postcode range, not per building. The scripts
  spread them over the addresses, small buildings first.
