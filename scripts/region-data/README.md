# Data of an extra region

Makes the postcode map and the address file of a region from open data. Used for Delft; checked on
part of Alkmaar, where the gas total of 509 postcodes differs 0.25% from the file in use there.

Run in a working folder outside the repository, with `mapbox-vector-tile` installed:

```sh
mkdir source
python fetch_open_energy.py delft 4.315 51.955 4.400 52.035
python make_energy_file.py delft congestie_pc6.csv TT028_10,TT037_10,TT038_10 source/delft-energy.csv
python make_pc6_map.py delft source/delft-energy.csv delft_energy_map.geojson 4.315 51.955 4.400 52.035
```

`congestie_pc6.csv` is the capacity map file of Netbeheer Nederland. The address file is input for
`build_scenario_package.py` of congestion-backend; the package goes into the `scenario-packages`
volume. The postcode map goes to `policy-tool-frontend/data/`.

**Limit:** only small gas connections are known. Homes with a shared boiler or district heating are
missing. In Delft as a whole the gas of homes is 1.15 times the CBS figure (Alkmaar: also 1.15), but
in Voorhof 0.55 and in Buitenhof 0.75 times.
