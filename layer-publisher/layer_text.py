"""Texts that GeoServer shows with the layers, for people who do not see the dashboard."""

from __future__ import annotations

from typing import Any

SERVICE_TITLE = "Map layers of the Illuminator dashboard"
SERVICE_ABSTRACT = (
    "Energy and electricity grid data of Alkmaar and Delft from the REFORMERS project. Many values are estimates of "
    "our models, not measurements; the text of each layer says so and names the source and the year. Coordinates in "
    "degrees are rounded to 4 decimals, about 10 metres; ask for EPSG:28992 if you need them more precisely."
)
NO_LICENCE = "Licence: not known. Ask the source before you pass this on."


def layer_abstract(config: dict[str, Any]) -> str:
    """Description, period, source and licence of one layer of the manifest."""
    origin = config["origin"]
    licence = f"Licence of the source: {origin['licence']}." if origin["licence"] else NO_LICENCE
    return f"{config['description']} Period: {origin['period']}. Source: {origin['credit']} {licence}"
