import json
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from transformer_baseline import BaselineUnavailable, TransformerBaselineStore

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

LAYER_REGISTRY_PATH = Path(
    os.getenv("LAYER_REGISTRY_PATH", "/app/config/layer-manifest.json")
)
TRANSFORMER_PROFILE_CACHE_PATH = Path(
    os.getenv(
        "TRANSFORMER_PROFILE_CACHE_PATH",
        "/app/data/transformer-profiles/baseline-2023.json.gz",
    )
)
TRANSFORMER_BASELINE = TransformerBaselineStore(TRANSFORMER_PROFILE_CACHE_PATH)


@app.get("/")
def home():
    return {"message": "Policy Tool API is active"}

@app.get("/layers")
def layers():
    try:
        manifest = json.loads(LAYER_REGISTRY_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=503, detail="Layer registry is unavailable.") from exc

    records = []
    for layer in manifest.get("layers", []):
        source = layer.get("source", {})
        records.append(
            {
                "id": layer["id"],
                "local_id": layer["local_id"],
                "title": layer["title"],
                "description": layer["description"],
                "model": layer["model"],
                "group": layer["group"],
                "model_id": layer["model_id"],
                "model_version": layer["model_version"],
                "metadata_contract_version": layer["metadata_contract_version"],
                "metadata_url": source.get("metadata_url"),
                "geometry_type": layer["geometry_type"],
                "selectable_feature_type": layer["selectable_feature_type"],
                "crs": source["crs"],
                "attributes": layer["attributes"],
                "data_quality": layer["data_quality"],
                "services": layer["services"],
                "style": layer["style"],
                "actions": layer["actions"],
            }
        )
    return {
        "contract_version": manifest["contract_version"],
        "layers": records,
    }


@app.post("/transformer-profiles/pc6/{pc6}")
def transformer_profiles_pc6(pc6: str):
    try:
        return TRANSFORMER_BASELINE.response_for("pc6", pc6)
    except BaselineUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/transformer-profiles/pv/cbs-buurt/{buurt_code}")
def transformer_profiles_pv_buurt(buurt_code: str):
    try:
        return TRANSFORMER_BASELINE.response_for("cbs_buurt", buurt_code)
    except BaselineUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
