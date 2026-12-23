"""Make the energy profiles per neighbourhood (buurt) from the Energiegebiedsprofielen.

usage: make_profiles.py ELECTRICITY.parquet GAS.parquet TOWN BORDERS.geojson OUT_DIR

The parquet files are the open data product "Energiegebiedsprofielen" of the Dutch grid operators.
BORDERS.geojson gives the CBS names and codes; make_heating_map.py makes it.
Writes one file <buurt code>.bin.gz per neighbourhood and one index.json with yearly figures.
A .bin.gz file holds little-endian int16 values in the order of time: electricity taken from the grid and fed
into the grid (kWh per quarter), then gas (m3 per hour). -32768 means not published.
A few gas values in the source are below zero; they are kept.
Needs pyarrow and numpy.
"""
import gzip, json, sys
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

MISSING = -32768
QUARTERS, HOURS = 35040, 8760
# The first moment of the files. Both write local Dutch time, although the column says UTC.
START = {QUARTERS: "2025-11-01T00:00", HOURS: "2025-10-01T06:00"}


def town_rows(path, town):
    """The rows of one municipality, read in parts because the files are large."""
    source, parts = pq.ParquetFile(path), []
    for i in range(source.num_row_groups):
        names = source.read_row_group(i, columns=["Gemeente"])["Gemeente"]
        mask = pc.equal(names, town)
        if pc.any(mask).as_py():
            parts.append(source.read_row_group(i).filter(mask))
    return pa.concat_tables(parts)


def encode(values):
    """int16 with MISSING for empty values."""
    empty = np.isnan(values)
    if values[~empty].size and np.abs(values[~empty]).max() > 32767:
        raise ValueError("value outside the range of int16")
    return np.where(empty, MISSING, values).astype("<i2")


def series(table, column, steps):
    """{neighbourhood name: values in the order of time}"""
    names = table["Buurt"].combine_chunks().dictionary_encode()
    index = np.asarray(names.indices)
    times = table["Datumtijd"].combine_chunks().cast("int64").to_numpy()
    values = table[column].combine_chunks().to_numpy(zero_copy_only=False).astype(float)
    first = np.datetime64(START[steps], "ms").astype("int64")
    result = {}
    for i, name in enumerate(names.dictionary.to_pylist()):
        rows = np.flatnonzero(index == i)
        if len(rows) != steps or times[rows].min() != first:
            raise ValueError(f"{name}: {len(rows)} values instead of {steps}, or another start")
        result[name] = encode(values[rows[np.argsort(times[rows], kind="stable")]])
    return result


def total(values):
    """The sum over the year, or None when something is not published."""
    return None if (values == MISSING).any() else int(values.astype(int).sum())


def main(electricity, gas, town, borders, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    power, heat = town_rows(electricity, town), town_rows(gas, town)
    data = {
        "import_kwh": series(power, "Verbruik afname (KWH)", QUARTERS),
        "feed_in_kwh": series(power, "Verbruik invoeding (KWH)", QUARTERS),
        "gas_m3": series(heat, "Verbruik afname (M3)", HOURS),
    }
    codes = {f["properties"]["buurt_name"]: f["properties"]["buurt_code"] for f in json.loads(Path(borders).read_text())["features"]}
    unknown = {name for part in data.values() for name in part} - set(codes)
    if unknown:
        raise ValueError(f"names without a CBS code: {sorted(unknown)}")
    index = {}
    for name, code in sorted(codes.items(), key=lambda item: item[1]):
        parts = [data[key].get(name, np.full(HOURS if key == "gas_m3" else QUARTERS, MISSING, "<i2")) for key in data]
        index[code] = {key: total(part) for key, part in zip(data, parts)}
        if any(value is not None for value in index[code].values()):
            # mtime=0: the same data gives the same file.
            (out / f"{code}.bin.gz").write_bytes(gzip.compress(b"".join(p.tobytes() for p in parts), 9, mtime=0))
    (out / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    size = sum(f.stat().st_size for f in out.iterdir())
    print(town, len(index), "neighbourhoods,", {key: sum(v[key] is None for v in index.values()) for key in data}, "without figures,", size, "bytes")


if __name__ == "__main__":
    main(*sys.argv[1:])
