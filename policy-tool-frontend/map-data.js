(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.Pc6MapData = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=policy_tool_pc6_energy&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const PV_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=pv_capacity&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const GRID_LINES_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=grid_lines&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const GRID_TRANSFORMERS_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=grid_transformers&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const GRID_LV_MV_REACH_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=grid_lv_mv_transformer_reach&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const GRID_MV_HV_REACH_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=grid_mv_hv_transformer_reach&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const GRID_CAPACITY_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=grid_capacity_limits&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const EV_CHARGERS_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=public_ev_chargers&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const CONSUMPTION_AREAS_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=consumption_electricity_areas&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const WIND_TURBINES_WFS_URL = '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=public_wind_turbines&outputFormat=application%2Fjson&srsName=EPSG%3A4326';
    const HEAT_LAYER_IDS = Object.freeze([
        'reported_neighbourhood_heat_consumers',
        'inferred_pc6_heat_consumers',
        'registered_heat_network_developments',
        'documented_actual_heat_sources',
        'documented_large_heat_consumers',
        'potential_heat_sources'
    ]);
    const HEAT_WFS_URLS = Object.freeze(Object.fromEntries(
        HEAT_LAYER_IDS.map((layerId) => [
            layerId,
            `/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=${layerId}&outputFormat=application%2Fjson&srsName=EPSG%3A4326`
        ])
    ));
    const FALLBACK_URL = 'data/alkmaar_energy_map.geojson';
    const FALLBACK_QUALITY = Object.freeze({
        datacompleetheid: 2,
        datacompleetheid_label: 'redelijke betrouwbaarheid',
        datacompleetheid_method: 'legacy-pc6-layer-qualitative-v1',
        evidence_summary: 'Combines real/open annual energy and building data with standard load profiles, enrichment, estimates, and assumptions.'
    });

    function validateFeatureCollection(data, source, allowEmpty = false) {
        const invalid = !data || data.type !== 'FeatureCollection' || !Array.isArray(data.features);
        if (invalid || (!allowEmpty && data.features.length === 0)) {
            const qualifier = allowEmpty ? 'valid' : 'non-empty';
            throw new Error(`${source} did not return a ${qualifier} GeoJSON FeatureCollection`);
        }
        return data;
    }

    async function fetchCollection(fetchImpl, url, source, allowEmpty = false) {
        const response = await fetchImpl(url, { headers: { Accept: 'application/geo+json, application/json' } });
        if (!response.ok) {
            throw new Error(`${source} returned HTTP ${response.status}`);
        }
        return validateFeatureCollection(await response.json(), source, allowEmpty);
    }

    function addFallbackQuality(data) {
        data.features.forEach((feature) => {
            feature.properties = feature.properties || {};
            Object.entries(FALLBACK_QUALITY).forEach(([key, value]) => {
                if (feature.properties[key] === undefined || feature.properties[key] === null) {
                    feature.properties[key] = value;
                }
            });
        });
        return data;
    }

    // Another region has its own PC6 layer and fallback file.
    async function loadPc6FeatureCollection(fetchImpl, region = null) {
        const url = region ? WFS_URL.replace('policy_tool_pc6_energy', region.typeName) : WFS_URL;
        const fallbackUrl = region ? region.fallback : FALLBACK_URL;
        try {
            const data = await fetchCollection(fetchImpl, url, 'GeoServer WFS');
            return { data, source: 'geoserver_wfs', fallbackReason: null };
        } catch (wfsError) {
            const fallback = await fetchCollection(fetchImpl, fallbackUrl, 'Static GeoJSON fallback');
            return {
                data: addFallbackQuality(fallback),
                source: 'static_geojson',
                fallbackReason: wfsError.message
            };
        }
    }

    async function loadPvFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, PV_WFS_URL, 'PV capacity GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadGridLinesFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, GRID_LINES_WFS_URL, 'Grid lines GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadGridTransformersFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, GRID_TRANSFORMERS_WFS_URL, 'Grid transformers GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadGridLvMvReachFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, GRID_LV_MV_REACH_WFS_URL, 'Grid LV/MV transformer reach GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadGridMvHvReachFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, GRID_MV_HV_REACH_WFS_URL, 'Grid MV/HV transformer reach GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadGridCapacityFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, GRID_CAPACITY_WFS_URL, 'Grid capaciteitskaart GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadEvChargersFeatureCollection(fetchImpl) {
        const data = await fetchCollection(
            fetchImpl,
            EV_CHARGERS_WFS_URL,
            'EV chargers GeoServer WFS'
        );
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadConsumptionAreasFeatureCollection(fetchImpl) {
        const data = await fetchCollection(
            fetchImpl,
            CONSUMPTION_AREAS_WFS_URL,
            'Consumption areas GeoServer WFS'
        );
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadWindTurbinesFeatureCollection(fetchImpl) {
        const data = await fetchCollection(fetchImpl, WIND_TURBINES_WFS_URL, 'Wind turbines GeoServer WFS');
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    async function loadHeatFeatureCollection(fetchImpl, layerId) {
        if (!HEAT_LAYER_IDS.includes(layerId)) {
            throw new Error(`Unknown Heat layer: ${layerId}`);
        }
        const data = await fetchCollection(
            fetchImpl,
            HEAT_WFS_URLS[layerId],
            `${layerId} GeoServer WFS`,
            true
        );
        return { data, source: 'geoserver_wfs', fallbackReason: null };
    }

    return {
        FALLBACK_QUALITY,
        FALLBACK_URL,
        CONSUMPTION_AREAS_WFS_URL,
        EV_CHARGERS_WFS_URL,
        GRID_CAPACITY_WFS_URL,
        GRID_LINES_WFS_URL,
        GRID_LV_MV_REACH_WFS_URL,
        GRID_MV_HV_REACH_WFS_URL,
        GRID_TRANSFORMERS_WFS_URL,
        HEAT_LAYER_IDS,
        HEAT_WFS_URLS,
        PV_WFS_URL,
        WIND_TURBINES_WFS_URL,
        WFS_URL,
        addFallbackQuality,
        loadGridCapacityFeatureCollection,
        loadGridLinesFeatureCollection,
        loadGridLvMvReachFeatureCollection,
        loadGridMvHvReachFeatureCollection,
        loadGridTransformersFeatureCollection,
        loadConsumptionAreasFeatureCollection,
        loadEvChargersFeatureCollection,
        loadHeatFeatureCollection,
        loadPc6FeatureCollection,
        loadPvFeatureCollection,
        loadWindTurbinesFeatureCollection,
        validateFeatureCollection
    };
}));
