// Initialize Map
// An older cached page has no regions.js; it shows the first region.
const region = typeof Regions === 'undefined'
    ? { id: 'alkmaar', center: [52.632, 4.753] } : Regions.current(window.location.pathname);
const map = L.map('map', { zoomControl: false }).setView(region.center, 13);

L.control.zoom({ position: 'bottomleft' }).addTo(map);

// Add Base Layer
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    opacity: 0.85
}).addTo(map);

let pc6Layer;
// A browser can combine a cached older index.html, without this panel, with this file.
const hasElectrificationPanel = typeof ElectrificationScenario !== 'undefined'
    && typeof initializeElectrificationPanel === 'function'
    && document.getElementById('electrification-stations') !== null;
let activeSidePanel = 'scenario';
let pvLayer;
let gridLineLayers = {};
let gridTransformerLayers = {};
let gridLvMvReachLayer;
let gridCapacityLayer;
let gridHasFit = false;
let windTurbinesLayer;
let evChargersLayer;
let consumptionAreasLayer;
// The model has one figure for the companies of this whole district.
const GRAFT_DE_RIJP = 'WK036110';
let graftCompaniesKwh = null;
const heatMapLayers = {};
const heatFeatureCollections = {};
let heatHasFit = false;
let currentMetric = 'gas';
let heatingMethodLayer = null;
let heatingMethodLoading = false;
let heatingMethodFailed = false;
let energyProfilesLayer = null;
let energyProfilesLoading = false;
let energyProfilesFailed = false;
let largeUsersLayer = null;
let largeUsersLoading = false;
let largeUsersFailed = false;
let pc6LayerSource = 'loading';
let pvLayerSource = 'loading';
const gridLayerSources = {
    grid_lines: 'loading',
    grid_transformers: 'loading',
    grid_lv_mv_transformer_reach: 'loading'
};
// The capaciteitskaart is optional and loaded on first use; it does not count
// towards the grid status.
let gridCapacityLoad = null;
const gridCanvasRenderer = L.canvas({ padding: 0.5 });
let windTurbinesLayerSource = 'loading';
let evChargersLayerSource = 'loading';
let consumptionAreasLayerSource = 'loading';
const heatLayerSources = Object.fromEntries(
    Pc6MapData.HEAT_LAYER_IDS.map((layerId) => [layerId, 'loading'])
);

const HEAT_LAYER_UI = {
    reported_neighbourhood_heat_consumers: {
        title: 'Neighbourhood heat consumers',
        geometry: 'area',
        fields: [
            ['area_name', 'Area', ''],
            ['reported_connected_share_pct', 'Homes with district heating, CBS', '%'],
            ['reference_year', 'Year of the CBS share (provisional)', ''],
            ['connected_dwellings_estimate', 'Connected homes (estimate)', ''],
            ['heat_demand_estimate_gj_per_year', 'Estimated heat demand', ' GJ/year']
        ]
    },
    inferred_pc6_heat_consumers: {
        title: 'District heating, estimate per postcode',
        geometry: 'area',
        fields: [
            ['postcode6', 'Postcode', ''],
            ['allocated_connected_dwellings_est', 'Homes with district heating (estimate)', ''],
            ['heat_demand_gj_year_est', 'Estimated heat demand', ' GJ/year'],
            ['liander_crosscheck_status', 'Check with gas connections (Liander 2023)', '']
        ]
    },
    registered_heat_network_developments: {
        title: 'Heat network in development',
        geometry: 'area',
        fields: [
            ['development_name', 'Development', ''],
            ['development_phase', 'Phase', ''],
            ['status_date', 'Status date', ''],
            ['planned_heat_source_description', 'Planned source', '']
        ]
    },
    documented_actual_heat_sources: {
        title: 'Heat source in use',
        geometry: 'point',
        fields: [
            ['source_name', 'Source', ''],
            ['source_status', 'Status', ''],
            ['technology', 'Technology', '']
        ]
    },
    documented_large_heat_consumers: {
        title: 'Large heat user',
        geometry: 'point',
        fields: [
            ['consumer_name', 'Consumer', ''],
            ['connection_evidence', 'Connection evidence', ''],
            ['annual_heat_consumption', 'Annual consumption', ' GJ/year']
        ]
    },
    potential_heat_sources: {
        title: 'Possible heat source',
        geometry: 'point',
        fields: [
            ['source_name', 'Source', ''],
            ['source_type', 'Type', ''],
            ['potential_thermal_capacity_mw', 'Capacity, rough estimate', ' MWth'],
            ['temperature_c', 'Temperature', ' °C']
        ]
    }
};

// What a reader must know per heat layer, and plain words for the codes of the model.
const HEAT_LAYER_NOTES = Object.freeze({
    reported_neighbourhood_heat_consumers: `The layer "Current heating of homes" shows 2025. CBS used a better source for
        that year, so a difference is not only growth and the two years cannot be compared directly.`,
    inferred_pc6_heat_consumers: `The number of homes per neighbourhood comes from CBS (2024). The model spreads them over the
        postcodes, first to postcodes with little gas use (CBS 2023). It is an estimate, not a register of connections.`,
    documented_actual_heat_sources: 'Collected by hand from pages of HVC, mostly about 2024. Not a complete list of heat sources.',
    documented_large_heat_consumers: 'Examples, collected by hand from pages of HVC, mostly about 2024. Not a complete list.',
    potential_heat_sources: `Rough estimate of RVO and PBL. Most capacities are standard values per type of company, not
        measured, and the heat may not be available. For some locations the source does not know the name ("Onbekend").`
});
const HEAT_WORDS = Object.freeze({
    conflicts_active_gas_connections: 'Doubtful: there are still active gas connections',
    supports_low_active_gas: 'Fits: few active gas connections',
    supports_no_liander_gas_row: 'Fits: no gas connections in the data',
    inconclusive_privacy_aggregation: 'Not clear: only published for several postcodes together',
    inconclusive_mixed_active_gas: 'Not clear: some homes still have an active gas connection',
    inconclusive_electricity_count_mismatch: 'Not clear: the numbers of connections and homes do not match',
    model_allocation_fallback_without_pc6_signal: 'Placed here without evidence in the postcode itself',
    model_inference_corroborated_by_exact_pc6_counts: 'Low gas use, and the gas connections fit',
    model_inference_liander_privacy_crosscheck_inconclusive: 'Low gas use, the gas connections are not clear',
    model_inference_conflicts_with_exact_pc6_counts: 'Low gas use, but there are active gas connections',
    model_inference_inconclusive: 'Low gas use, the gas connections are not clear',
    model_exclusion_possible_electric_heating: 'Low gas and high electricity use: possibly electric heating',
    unallocated_pc6_candidate: 'Low gas use, but no known heat network',
    registered_aggregate_with_model_estimate: 'Share published by CBS; number of homes and heat are estimated',
    documented_operating_source: 'Described by the operator',
    documented_example_consumer_not_complete_register: 'Described by the operator',
    registered_development_not_operational_fact: 'Registered plan; this does not say that it is in use',
    registered_potential_source_not_connection_fact: 'Possible source, not connected'
});
const CONSUMPTION_METHODS = Object.freeze({
    cbs_wijk_business_buurt_proxy_v1: 'company use of the district (CBS), spread over its neighbourhoods with an estimate',
    residential_anchor_geometry_completion_v1: 'homes only; company use is not known for this neighbourhood'
});

// A moment as a normal date in Dutch time: 2025-10-31T23:00:00Z is 1 November.
function formatDate(value) {
    const date = new Date(value);
    return !value || Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleDateString('en-GB', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam'
    });
}

// In the villages of Graft-De Rijp the model only knows the homes; the companies are one figure for the district.
// A 0 means that the model had nothing to place there, not that nothing is used.
const isHomesOnly = (prop) => prop.spatial_unit_type === 'buurt' && !prop.business_electricity_kwh;
const isCompaniesOnly = (prop) => prop.spatial_unit_type === 'buurt' && !prop.residential_electricity_kwh;
const isPartial = (prop) => isHomesOnly(prop) || isCompaniesOnly(prop);
// CBS does not publish the solar panels of homes in every neighbourhood.
const isPvWithoutHomes = (prop) => prop.residential_input_status === 'suppressed';

// Unified Color Logic
function getColor(d, type) {
    if (type === 'gas') {
        return d > 1500 ? '#800026' : d > 1200 ? '#bd0026' : d > 1000 ? '#e31a1c' :
               d > 800  ? '#fc4e2a' : d > 600  ? '#fd8d3c' : d > 400  ? '#feb24c' : '#fed976';
    } else {
        return d > 4000 ? '#084594' : d > 3500 ? '#2171b5' : d > 3000 ? '#4292c6' :
               d > 2500 ? '#6baed6' : d > 2000 ? '#9ecae1' : d > 1500 ? '#c6dbef' : '#deebf7';
    }
}

function getPvColor(value) {
    return value > 25000 ? '#005a32' : value > 15000 ? '#238b45' :
           value > 7500 ? '#41ab5d' : value > 3000 ? '#78c679' :
           value > 1000 ? '#addd8e' : value > 0 ? '#d9f0a3' : '#f0f0f0';
}

function getConsumptionColor(value) {
    return value > 30000000 ? '#54278f' : value > 15000000 ? '#756bb1' :
           value > 7500000 ? '#9e9ac8' : value > 3000000 ? '#cbc9e2' :
           value > 1000000 ? '#dadaeb' : value > 0 ? '#f2f0f7' : '#f0f0f0';
}

// null when the source does not publish a value for this postcode. A gas value of 0 means no gas connection.
function pc6Value(properties) {
    const value = currentMetric === 'gas' ? properties.p6_gasm3_2023 : properties.p6_kwh_2023;
    return value === null || value === undefined ? null : Number(value) || 0;
}

function style(feature) {
    const styleObj = {
        weight: 0.8,
        opacity: 0.4,
        color: '#ffffff',
        fillOpacity: 0.62,
        fillColor: pc6Value(feature.properties) === null
            ? '#c3c8d2' : hasNoGas(feature.properties) ? NO_GAS_COLOR
                : getColor(pc6Value(feature.properties), currentMetric)
    };
    if (hasElectrificationPanel
        && electrificationSelection.has(
            ElectrificationScenario.normalizePostcode(feature.properties.postcode6))) {
        styleObj.weight = 3.5;
        // Cyan stands out on the red gas map, orange on the blue electricity map.
        styleObj.color = currentMetric === 'gas' ? '#00a6d6' : '#ec6842';
        styleObj.opacity = 1;
        styleObj.fillOpacity = 0.85;
    }
    return styleObj;
}

const NO_GAS_COLOR = '#ffffff';
function hasNoGas(properties) {
    return currentMetric === 'gas' && pc6Value(properties) === 0;
}

function pc6Tooltip(layer) {
    const properties = layer.feature.properties;
    const unit = currentMetric === 'gas' ? 'm³ gas' : 'kWh';
    return `<strong>${escapeHtml(properties.postcode6)}</strong><br>`
        + (pc6Value(properties) === null ? 'Not available' : hasNoGas(properties) ? 'No gas connection'
            : `${Math.round(pc6Value(properties)).toLocaleString('nl-NL')} ${unit} per connection`);
}

// The side panel shows either the scenario or the details of a clicked map feature.
function showSidePanel(name) {
    activeSidePanel = name;
    document.querySelectorAll('[data-side-panel]').forEach((tab) => {
        const selected = tab.dataset.sidePanel === name;
        tab.setAttribute('aria-selected', String(selected));
        const panel = document.getElementById(tab.getAttribute('aria-controls'));
        if (panel) panel.hidden = !selected;
    });
}

function openFeaturePanel() {
    showSidePanel('details');
    return document.getElementById('panel-content');
}

function pvStyle(feature) {
    return {
        fillColor: getPvColor(Number(feature.properties.pv_capacity_kwp || 0)),
        weight: isPvWithoutHomes(feature.properties) ? 2.5 : 0.9,
        opacity: 0.75,
        color: isPvWithoutHomes(feature.properties) ? '#d9480f' : '#ffffff',
        dashArray: isPvWithoutHomes(feature.properties) ? '5 4' : null,
        fillOpacity: 0.72
    };
}

function getGridLineColor(voltageLevel) {
    return {
        lv: '#c43d4f',
        mv: '#2378a7',
        hv: '#24292e',
        unknown: '#7f8c8d'
    }[voltageLevel] || '#7f8c8d';
}

function gridLineStyle(feature) {
    return {
        color: getGridLineColor(feature.properties.voltage_level),
        weight: feature.properties.voltage_level === 'lv' ? 3 : 4,
        opacity: 0.9
    };
}

function gridTransformerStyle(feature) {
    const isHighVoltage = feature.properties.transformer_type === 'mv_hv';
    return {
        radius: isHighVoltage ? 8 : 6,
        color: '#ffffff',
        weight: 2,
        fillColor: isHighVoltage ? '#e58c2c' : '#7651a8',
        fillOpacity: 0.95
    };
}

function evChargerStyle(feature) {
    const maximumPower = Number(feature.properties.max_power_kw || 0);
    return {
        radius: maximumPower >= 50 ? 7 : maximumPower >= 22 ? 6 : 5,
        color: '#ffffff',
        weight: 1.5,
        fillColor: '#008b8b',
        fillOpacity: 0.9
    };
}

function consumptionAreaStyle(feature) {
    const isWijk = feature.properties.spatial_unit_type === 'wijk';
    const annualConsumption = feature.properties.annual_electricity_consumption_kwh ??
        feature.properties.annual_electricity_kwh;
    return {
        fillColor: getConsumptionColor(Number(annualConsumption || 0)),
        weight: isWijk ? 2.5 : isPartial(feature.properties) ? 2 : 0.9,
        opacity: 0.85,
        color: isWijk ? '#3f2b63' : isPartial(feature.properties) ? '#d9480f' : '#ffffff',
        dashArray: isWijk ? '6 4' : isPartial(feature.properties) ? '3 4' : null,
        // Only the border of the district: a fill would change the colours of its villages.
        fillOpacity: isWijk ? 0 : 0.68
    };
}

function getReachColor(componentId) {
    const colors = ['#16845b', '#9b5d18', '#7a4c9f', '#227ca3', '#a33f50', '#587c2d', '#8b6d1f'];
    const hash = String(componentId || '').split('').reduce(
        (value, character) => ((value * 31) + character.charCodeAt(0)) >>> 0,
        0
    );
    return colors[hash % colors.length];
}

function windTurbineStyle(feature) {
    const capacity = Number(feature.properties.capacity_kw || 0);
    return {
        radius: Math.max(6, Math.min(10, 5 + capacity / 800)),
        color: '#ffffff',
        weight: 2,
        fillColor: '#16856b',
        fillOpacity: 0.95
    };
}

function heatLayerStyle(layerId, feature) {
    return HeatVisualization.layerStyle(layerId, feature);
}

function gridReachStyle(feature) {
    const properties = feature.properties || {};
    if (properties.assignment_status === 'unavailable') return GRID_UNAVAILABLE_STYLE;
    const color = getReachColor(
        properties.dominant_transformer_id || properties.component_id
    );
    return {
        color, weight: 2, opacity: 0.8, fillColor: color, fillOpacity: 0.18,
        dashArray: properties.is_ambiguous ? '5 4' : null
    };
}

// A PC6 that Grid could not assign (or EDSN does not cover) is grey and dashed.
const GRID_UNAVAILABLE_STYLE = {
    color: '#6b7280', weight: 1.5, opacity: 0.8, fillColor: '#9ca3af',
    fillOpacity: 0.25, dashArray: '4 4'
};
// Both directions published, but different voedingsgebieden: grey and dotted.
const GRID_CAPACITY_SPLIT_STYLE = {
    color: '#4b5563', weight: 1.5, opacity: 0.8, fillColor: '#d1d5db',
    fillOpacity: 0.3, dashArray: '1 4'
};

// One colour per EDSN voedingsgebied.
function gridCapacityStyle(feature) {
    const properties = feature.properties || {};
    if (properties.assignment_status !== 'available') return GRID_UNAVAILABLE_STYLE;
    const id = voedingsgebiedId(properties);
    if (id === null) return GRID_CAPACITY_SPLIT_STYLE;
    const color = voedingsgebiedColor(id);
    return { color, weight: 1, opacity: 0.7, fillColor: color, fillOpacity: 0.35 };
}

// Distinct colours, assigned in sorted order once the layer has loaded.
const VOEDINGSGEBIED_PALETTE = [
    '#16845b', '#9b5d18', '#7a4c9f', '#227ca3', '#a33f50',
    '#587c2d', '#c2185b', '#00838f', '#5d4037', '#3949ab'
];
const voedingsgebiedColors = new Map();

function assignVoedingsgebiedColors(collection) {
    const ids = new Set();
    collection.features.forEach((feature) => {
        const properties = feature.properties || {};
        const id = voedingsgebiedId(properties);
        if (properties.assignment_status === 'available' && id !== null) ids.add(id);
    });
    [...ids].sort().forEach((id, index) => {
        voedingsgebiedColors.set(id, VOEDINGSGEBIED_PALETTE[index % VOEDINGSGEBIED_PALETTE.length]);
    });
}

function voedingsgebiedColor(id) {
    return voedingsgebiedColors.get(id) || getReachColor(id);
}

// The PC6's voedingsgebied only when EDSN gives the same one for withdrawal and
// injection. Grid owns the matching; the map does not pick one direction over the other.
function voedingsgebiedId(properties) {
    const withdrawal = properties.withdrawal_service_area_id;
    const injection = properties.injection_service_area_id;
    return withdrawal && withdrawal === injection ? withdrawal : null;
}

function ensureGridCapacityLayer() {
    if (!gridCapacityLoad) {
        gridCapacityLoad = (async () => {
            try {
                const result = await Pc6MapData.loadGridCapacityFeatureCollection(fetch);
                assignVoedingsgebiedColors(result.data);
                gridCapacityLayer = L.geoJSON(result.data, {
                    renderer: gridCanvasRenderer,
                    style: gridCapacityStyle,
                    onEachFeature: (feature, layer) => {
                        layer.on({
                            mouseover: (event) => event.target.setStyle({ weight: 3, fillOpacity: 0.55 }),
                            mouseout: (event) => event.target.setStyle(gridCapacityStyle(feature)),
                            click: (event) => {
                                updateGridCapacitySidePanel(feature.properties);
                                map.fitBounds(event.target.getBounds(), { padding: [40, 40], maxZoom: 16 });
                            }
                        });
                    }
                });
            } catch (error) {
                console.error('Grid capaciteitskaart load failed:', error);
                const control = document.getElementById('grid-capacity-areas');
                control.checked = false;
                control.disabled = true;
                control.parentElement.title = 'Voedingsgebied layer is unavailable';
            }
        })();
    }
    return gridCapacityLoad;
}

// Data Loading
function renderLayerStatus(source, fallbackReason = null) {
    const status = document.getElementById('layer-source-status');
    status.dataset.state = source;
    status.textContent = source === 'geoserver_wfs'
        ? 'Live GeoServer WFS'
        : source === 'partial'
            ? 'Some sublayers unavailable'
            : source === 'published_file'
                ? ({ heating_method: 'Provisional figures, 2025', large_users: 'Calculated from published figures' }[currentMetric]
                    ?? 'Published figures')
            : source === 'static_geojson'
                ? 'Static fallback active'
                : source === 'failed'
                    ? 'Layer unavailable'
                    : source === 'empty'
                        ? 'No sublayers selected'
                        : 'Loading layer';
    status.title = fallbackReason || '';
}

function getGridNetworkSource() {
    const sources = Object.values(gridLayerSources);
    if (sources.every((source) => source === 'geoserver_wfs')) return 'geoserver_wfs';
    if (sources.some((source) => source === 'loading')) return 'loading';
    if (sources.some((source) => source === 'geoserver_wfs')) return 'partial';
    return 'failed';
}

function selectedHeatViewIds() {
    return [...document.querySelectorAll('[data-heat-view]:checked')]
        .map((control) => control.dataset.heatView);
}

function selectedHeatLayerIds() {
    return [...new Set(selectedHeatViewIds().map(
        (viewId) => HeatVisualization.sourceLayerId(viewId)
    ))];
}

function getHeatNetworkSource() {
    const selectedSources = selectedHeatLayerIds().map(
        (layerId) => heatLayerSources[layerId]
    );
    if (selectedSources.length === 0) return 'empty';
    if (selectedSources.every((source) => source === 'geoserver_wfs')) return 'geoserver_wfs';
    if (selectedSources.some((source) => source === 'loading')) return 'loading';
    if (selectedSources.some((source) => source === 'geoserver_wfs')) return 'partial';
    return 'failed';
}

function updateLayerStatus(layerName, source, fallbackReason = null) {
    if (layerName === 'pv_capacity') {
        pvLayerSource = source;
    } else if (Object.hasOwn(gridLayerSources, layerName)) {
        gridLayerSources[layerName] = source;
    } else if (layerName === 'public_wind_turbines') {
        windTurbinesLayerSource = source;
    } else if (layerName === 'ev_chargers') {
        evChargersLayerSource = source;
    } else if (layerName === 'consumption_areas') {
        consumptionAreasLayerSource = source;
    } else if (Pc6MapData.HEAT_LAYER_IDS.includes(layerName)) {
        heatLayerSources[layerName] = source;
    } else {
        pc6LayerSource = source;
    }
    const activeLayer = ['gas', 'elec'].includes(currentMetric) ? 'pc6' : currentMetric;
    if (activeLayer === 'grid_network' && Object.hasOwn(gridLayerSources, layerName)) {
        renderLayerStatus(getGridNetworkSource(), fallbackReason);
    } else if (activeLayer === 'heat_network' && Pc6MapData.HEAT_LAYER_IDS.includes(layerName)) {
        renderLayerStatus(getHeatNetworkSource(), fallbackReason);
    } else if (activeLayer === layerName) {
        renderLayerStatus(source, fallbackReason);
    }
}

function refreshLayerStatus() {
    const activeLayer = ['gas', 'elec'].includes(currentMetric) ? 'pc6' : currentMetric;
    const sources = {
        pc6: pc6LayerSource,
        pv_capacity: pvLayerSource,
        grid_network: getGridNetworkSource(),
        ev_chargers: evChargersLayerSource,
        consumption_areas: consumptionAreasLayerSource,
        public_wind_turbines: windTurbinesLayerSource,
        heating_method: heatingMethodLayer ? 'published_file' : heatingMethodFailed ? 'failed' : 'loading',
        energy_profiles: energyProfilesLayer ? 'published_file' : energyProfilesFailed ? 'failed' : 'loading',
        large_users: largeUsersLayer ? 'published_file' : largeUsersFailed ? 'failed' : 'loading',
        heat_network: getHeatNetworkSource(),
        ...heatLayerSources
    };
    renderLayerStatus(sources[activeLayer]);
}

function updateLayerQualitySummary() {
    const label = document.getElementById('layer-quality-label');
    const meter = document.getElementById('layer-quality-meter');
    const isPvCapacity = currentMetric === 'pv_capacity';
    const isGrid = currentMetric === 'grid_network';
    const isEv = currentMetric === 'ev_chargers';
    const isConsumption = currentMetric === 'consumption_areas';
    const isWind = currentMetric === 'public_wind_turbines';
    const isHeat = currentMetric === 'heat_network';
    label.textContent = (isGrid || isWind || isHeat)
        ? 'Data completeness per item'
        : isEv ? 'Data completeness 0-2/3'
            : isConsumption ? 'Data completeness 1-2/3'
            : isPvCapacity ? 'Data completeness 1-2/3' : 'Data completeness 2/3';
    // Nobody assessed the published neighbourhood files.
    const isAssessed = !['heating_method', 'energy_profiles', 'large_users'].includes(currentMetric);
    if (!isAssessed) label.textContent = 'Data completeness not assessed';
    meter.style.display = isAssessed ? '' : 'none';
    meter.title = (isPvCapacity || isGrid || isWind || isHeat || isEv || isConsumption)
        ? 'The completeness differs within this layer'
        : 'One score for the whole layer';
}

function gridControlChecked(id) {
    return Boolean(document.getElementById(id)?.checked);
}

function allGridLayers() {
    return [
        ...Object.values(gridLineLayers),
        gridLvMvReachLayer,
        ...Object.values(gridTransformerLayers),
        gridCapacityLayer
    ].filter(Boolean);
}

// The capaciteitskaart is on by default, but only loaded when the grid layer is opened.
async function showGridCapacityWhenLoaded() {
    if (gridCapacityLayer || !gridControlChecked('grid-capacity-areas')) return;
    await ensureGridCapacityLayer();
    if (currentMetric !== 'grid_network') return;
    applyGridVisibility(true);
    updateLegend();
}

function selectedGridLayers() {
    const layers = [];
    if (gridControlChecked('grid-capacity-areas') && gridCapacityLayer) layers.push(gridCapacityLayer);
    if (gridControlChecked('grid-lv-mv-reach') && gridLvMvReachLayer) layers.push(gridLvMvReachLayer);
    if (gridControlChecked('grid-lv-lines') && gridLineLayers.lv) layers.push(gridLineLayers.lv);
    if (gridControlChecked('grid-mv-lines') && gridLineLayers.mv) layers.push(gridLineLayers.mv);
    if (gridControlChecked('grid-hv-lines') && gridLineLayers.hv) layers.push(gridLineLayers.hv);
    if (gridControlChecked('grid-lv-mv-transformers') && gridTransformerLayers.lv_mv) layers.push(gridTransformerLayers.lv_mv);
    if (gridControlChecked('grid-mv-hv-transformers') && gridTransformerLayers.mv_hv) layers.push(gridTransformerLayers.mv_hv);
    return layers;
}

function applyGridVisibility(fit = false) {
    allGridLayers().forEach((layer) => {
        if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    if (currentMetric !== 'grid_network') return;

    const visibleLayers = selectedGridLayers();
    visibleLayers.forEach((layer) => layer.addTo(map));
    Object.values(gridLineLayers).forEach((layer) => {
        if (map.hasLayer(layer) && layer.bringToFront) layer.bringToFront();
    });
    Object.values(gridTransformerLayers).forEach((layer) => {
        if (map.hasLayer(layer) && layer.bringToFront) layer.bringToFront();
    });
    if (fit && visibleLayers.length > 0) {
        const bounds = L.featureGroup(visibleLayers).getBounds();
        if (bounds.isValid()) {
            map.fitBounds(bounds, { padding: [24, 24] });
            gridHasFit = true;
        }
    }
}

function updateGridVisibilityPanel() {
    document.getElementById('grid-visibility').hidden = currentMetric !== 'grid_network';
}

function allHeatLayers() {
    return Object.values(heatMapLayers).filter(Boolean);
}

function selectedHeatLayers() {
    return selectedHeatViewIds()
        .map((viewId) => heatMapLayers[viewId])
        .filter(Boolean);
}

function applyHeatVisibility(fit = false) {
    allHeatLayers().forEach((layer) => {
        if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    if (currentMetric !== 'heat_network') return;

    const visibleLayers = selectedHeatLayers();
    visibleLayers.forEach((layer) => layer.addTo(map));
    HeatVisualization.HEAT_VIEW_IDS.forEach((viewId) => {
        const layer = heatMapLayers[viewId];
        if (layer && map.hasLayer(layer) && layer.bringToFront) layer.bringToFront();
    });
    if (fit && visibleLayers.length > 0) {
        const bounds = L.featureGroup(visibleLayers).getBounds();
        if (bounds.isValid()) {
            map.fitBounds(bounds, { padding: [24, 24] });
            heatHasFit = true;
        }
    }
}

function updateHeatVisibilityPanel() {
    const isHeat = currentMetric === 'heat_network';
    document.getElementById('heat-visibility').hidden = !isHeat;
    document.getElementById('heat-evidence-summary').hidden = !isHeat;
}

function updateHeatEvidenceSummary() {
    const neighbourhoods = heatFeatureCollections.reported_neighbourhood_heat_consumers;
    const pc6 = heatFeatureCollections.inferred_pc6_heat_consumers;
    if (neighbourhoods) {
        const connectedDwellings = neighbourhoods.features.reduce(
            (total, feature) => total + (Number(feature.properties?.connected_dwellings_estimate) || 0),
            0
        );
        const demandGj = neighbourhoods.features.reduce(
            (total, feature) => total + (Number(feature.properties?.heat_demand_estimate_gj_per_year) || 0),
            0
        );
        document.getElementById('heat-summary-consumers').textContent =
            `CBS 2024 (provisional): ${neighbourhoods.features.length} neighbourhoods with a published share, about ` +
            `${Math.round(connectedDwellings).toLocaleString('nl-NL')} connected homes; estimated heat demand ` +
            `${(demandGj / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} TJ/year. Other neighbourhoods are not included.`;
    }
    if (pc6) {
        const number = (value) => value.toLocaleString('nl-NL');
        const { total, supports, conflicts, unclear } = HeatVisualization.allocationSummary(pc6.features);
        document.getElementById('heat-summary-pc6').textContent =
            `Estimate per postcode: ${number(total[1])} homes in ${number(total[0])} postcodes. ` +
            'The other connected homes are not assigned to a postcode.';
        document.getElementById('heat-summary-crosscheck').textContent =
            `In ${number(conflicts[0])} of these postcodes (${number(conflicts[1])} homes) the estimate is doubtful, because homes ` +
            `there still have active gas connections. It fits in ${number(supports[0])} and is not clear in ${number(unclear[0])}.`;
    }
}

function setActiveMapLayer(fitActive = false) {
    const independentLayers = {
        pc6: pc6Layer,
        pv_capacity: pvLayer,
        ev_chargers: evChargersLayer,
        consumption_areas: consumptionAreasLayer,
        public_wind_turbines: windTurbinesLayer,
        heating_method: heatingMethodLayer,
        energy_profiles: energyProfilesLayer,
        large_users: largeUsersLayer
    };
    const activeLayerName = ['gas', 'elec'].includes(currentMetric) ? 'pc6' : currentMetric;
    Object.entries(independentLayers).forEach(([layerName, layer]) => {
        if (layer && layerName !== activeLayerName && map.hasLayer(layer)) {
            map.removeLayer(layer);
        }
    });
    applyGridVisibility(fitActive || (currentMetric === 'grid_network' && !gridHasFit));
    applyHeatVisibility(fitActive || (currentMetric === 'heat_network' && !heatHasFit));

    const activeLayer = independentLayers[activeLayerName];
    if (activeLayer && !map.hasLayer(activeLayer)) {
        activeLayer.addTo(map);
        if (activeLayerName !== 'pc6' && activeLayer.getLayers().length > 0) {
            map.fitBounds(activeLayer.getBounds());
        }
    }
    if (activeLayerName === 'pc6' && pc6Layer) pc6Layer.setStyle(style);
    document.body.dataset.postcodeLayer = String(activeLayerName === 'pc6');
    updateGridVisibilityPanel();
    updateHeatVisibilityPanel();
    document.getElementById('large-visibility').hidden = currentMetric !== 'large_users';
    refreshLayerStatus();
    updateLayerQualitySummary();
    updateLegend();
}

function heatingMethodStyle(feature) {
    const method = HeatingMethod.mainMethod(feature.properties);
    return {
        fillColor: method ? method.color : HeatingMethod.NO_DATA_COLOR,
        weight: 1, color: '#fff', opacity: 1, fillOpacity: method ? 0.72 : 0.45
    };
}

// Loaded when the layer is first chosen.
async function ensureHeatingMethodLayer() {
    if (heatingMethodLayer || heatingMethodLoading) return;
    heatingMethodLoading = true;
    heatingMethodFailed = false;
    try {
        const response = await fetch(region.heating);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        heatingMethodLayer = L.geoJSON(await response.json(), {
            style: heatingMethodStyle,
            onEachFeature: (feature, layer) => {
                layer.bindTooltip(escapeHtml(feature.properties.buurt_name), { sticky: true });
                layer.on({
                    mouseover: (e) => e.target.setStyle({ weight: 2, color: '#2f3640' }),
                    mouseout: (e) => heatingMethodLayer.resetStyle(e.target),
                    click: () => updateHeatingMethodSidePanel(feature.properties)
                });
            }
        });
    } catch (e) {
        console.error('Heating method data load failed:', e);
        heatingMethodFailed = true;
    } finally {
        heatingMethodLoading = false;
    }
    if (currentMetric === 'heating_method') setActiveMapLayer();
}

function updateHeatingMethodSidePanel(prop) {
    const rows = [...HeatingMethod.METHODS, { id: 'unknown', label: 'Unknown', color: HeatingMethod.NO_DATA_COLOR }];
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(prop.buurt_name)}</div>
        <div class="feature-identifier">${escapeHtml(prop.buurt_code)}</div>
        <div class="column-header">Homes by main heating (2025, provisional)</div>
        ${rows.map(({ id, label, color }) => `
        <div class="data-group">
            <div class="data-label"><i class="method-swatch" style="background:${color}"></i>${escapeHtml(label)}</div>
            <div class="data-value">${HeatingMethod.formatShare(prop[id])}</div>
        </div>`).join('')}
        <div class="pv-provenance">
            <strong>METHODOLOGY</strong><br>
            CBS derives the heating from energy deliveries, energy labels, subsidies and heat deliveries, so it is an
            estimate. Shares are rounded. CBS does not publish neighbourhoods with fewer than 100 homes or less than
            3% district heating. The figures of 2025 are provisional. "Mainly electric" and "District heating" include
            homes that still use some gas, for example with a hybrid heat pump or for cooking.<br>
            ${region.layers ? '' : `The layer "Heat network evidence" shows the share of 2024. CBS used a better source for
            2025, so a difference is not only growth and the two years cannot be compared directly.<br>`}
            Source: <a href="https://www.cbs.nl/nl-nl/maatwerk/2026/30/hoofdverwarmingsinstallaties-woningen-2025"
            target="_blank" rel="noopener">CBS, main heating installations of homes, 2025</a>,
            adapted (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>).
        </div>
    `;
}

// The borders are those of the heating layer: both follow the CBS neighbourhoods of 2025.
async function ensureEnergyProfilesLayer() {
    if (energyProfilesLayer || energyProfilesLoading) return;
    energyProfilesLoading = true;
    energyProfilesFailed = false;
    try {
        const [borders, totals] = await Promise.all([region.heating, `${region.profiles}index.json`].map(async (path) => {
            const response = await fetch(path);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
        }));
        energyProfilesLayer = L.geoJSON(borders, {
            style: ({ properties }) => {
                const kwh = totals[properties.buurt_code]?.import_kwh;
                return {
                    fillColor: EnergyProfiles.classColor(kwh),
                    weight: 1, color: '#fff', opacity: 1, fillOpacity: Number.isFinite(kwh) ? 0.72 : 0.45
                };
            },
            onEachFeature: ({ properties }, layer) => {
                layer.bindTooltip(escapeHtml(properties.buurt_name), { sticky: true });
                layer.on({
                    mouseover: (e) => e.target.setStyle({ weight: 2, color: '#2f3640' }),
                    mouseout: (e) => energyProfilesLayer.resetStyle(e.target),
                    click: () => showEnergyProfile(openFeaturePanel(), properties, totals[properties.buurt_code], region.profiles)
                });
            }
        });
    } catch (e) {
        console.error('Energy profiles load failed:', e);
        energyProfilesFailed = true;
    } finally {
        energyProfilesLoading = false;
    }
    if (currentMetric === 'energy_profiles') setActiveMapLayer();
}

async function ensureLargeUsersLayer() {
    if (largeUsersLayer || largeUsersLoading) return;
    largeUsersLoading = true;
    largeUsersFailed = false;
    try {
        const [borders, data] = await Promise.all([region.heating, region.largeUsers].map(async (path) => {
            const response = await fetch(path);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
        }));
        largeUsersLayer = createLargeUsersLayer(borders, data);
    } catch (e) {
        console.error('Large users load failed:', e);
        largeUsersFailed = true;
    } finally {
        largeUsersLoading = false;
    }
    if (currentMetric === 'large_users') setActiveMapLayer();
}

function createHeatMapLayer(layerId, featureCollection) {
    const config = HEAT_LAYER_UI[layerId];
    return L.geoJSON(featureCollection, {
        style: (feature) => heatLayerStyle(layerId, feature),
        pointToLayer: (feature, latlng) => L.circleMarker(
            latlng,
            heatLayerStyle(layerId, feature)
        ),
        onEachFeature: (feature, layer) => {
            layer.on({
                mouseover: (event) => event.target.setStyle({ weight: 4 }),
                mouseout: (event) => event.target.setStyle(
                    heatLayerStyle(layerId, feature)
                ),
                click: (event) => {
                    updateHeatSidePanel(layerId, feature.properties);
                    if (config.geometry === 'point') {
                        map.setView(event.target.getLatLng(), Math.max(map.getZoom(), 15));
                    } else {
                        map.fitBounds(event.target.getBounds(), {
                            padding: [40, 40],
                            maxZoom: 16
                        });
                    }
                }
            });
        }
    });
}

async function loadMap() {
    try {
        const result = await Pc6MapData.loadPc6FeatureCollection(fetch, region.pc6);
        const data = result.data;
        updateLayerStatus('pc6', result.source, result.fallbackReason);
        if (result.fallbackReason) {
            console.warn('GeoServer WFS unavailable; using static fallback:', result.fallbackReason);
        }

        pc6Layer = L.geoJSON(data, {
            style: style,
            onEachFeature: (feature, layer) => {
                layer.on({
                    mouseover: (e) => {
                        e.target.setStyle({ weight: 2, color: '#2f3640', fillOpacity: 0.7 });
                    },
                    mouseout: (e) => {
                        pc6Layer.resetStyle(e.target);
                    },
                    click: (e) => {
                        if (hasElectrificationPanel && activeSidePanel === 'scenario') {
                            toggleElectrificationPostcode(feature.properties.postcode6);
                            return;
                        }
                        updateSidePanel(feature.properties);
                        map.fitBounds(e.target.getBounds(), { padding: [40, 40], maxZoom: 17 });
                    }
                });
            }
        });
        pc6Layer.bindTooltip(pc6Tooltip, { sticky: true, className: 'map-tooltip' });
        pc6Layer.addTo(map);

        if (data.features.length > 0) {
            // Keep the area clear of the floating boxes on a wide screen.
            const left = window.matchMedia('(max-width: 760px)').matches ? 10 : 284;
            map.fitBounds(pc6Layer.getBounds(), {
                paddingTopLeft: [left, 10], paddingBottomRight: [10, 10]
            });
        }
    } catch (e) {
        console.error('PC6 data load failed:', e);
        updateLayerStatus('pc6', 'failed', e.message);
    }
    // The layers below exist for the first region only.
    if (region.layers) {
        setActiveMapLayer();
        return;
    }

    try {
        const result = await Pc6MapData.loadPvFeatureCollection(fetch);
        pvLayer = L.geoJSON(result.data, {
            style: pvStyle,
            onEachFeature: (feature, layer) => {
                layer.on({
                    mouseover: (e) => {
                        e.target.setStyle({ weight: 2, color: '#2f3640', fillOpacity: 0.82 });
                    },
                    mouseout: (e) => {
                        pvLayer.resetStyle(e.target);
                    },
                    click: (e) => {
                        updatePvSidePanel(feature.properties);
                        map.fitBounds(e.target.getBounds(), { padding: [40, 40], maxZoom: 16 });
                    }
                });
            }
        });
        updateLayerStatus('pv_capacity', result.source);
    } catch (e) {
        console.error('PV capacity data load failed:', e);
        updateLayerStatus('pv_capacity', 'failed', e.message);
        const pvControl = document.getElementById('r-pv-capacity');
        pvControl.disabled = true;
        pvControl.parentElement.title = 'PV capacity layer is unavailable';
    }

    try {
        const result = await Pc6MapData.loadEvChargersFeatureCollection(fetch);
        evChargersLayer = L.geoJSON(result.data, {
            pointToLayer: (feature, latlng) => L.circleMarker(
                latlng,
                evChargerStyle(feature)
            ),
            onEachFeature: (feature, layer) => {
                layer.on({
                    mouseover: (event) => event.target.setStyle({ weight: 3 }),
                    mouseout: (event) => event.target.setStyle(evChargerStyle(feature)),
                    click: (event) => {
                        updateEvSidePanel(feature.properties);
                        map.setView(event.target.getLatLng(), Math.max(map.getZoom(), 16));
                    }
                });
            }
        });
        updateLayerStatus('ev_chargers', result.source);
    } catch (error) {
        console.error('EV charger data load failed:', error);
        updateLayerStatus('ev_chargers', 'failed', error.message);
        const control = document.getElementById('r-ev-chargers');
        control.disabled = true;
        control.parentElement.title = 'EV charger layer is unavailable';
    }

    try {
        const result = await Pc6MapData.loadConsumptionAreasFeatureCollection(fetch);
        graftCompaniesKwh = result.data.features.map(({ properties }) => properties)
            .find((prop) => prop.spatial_unit_code === GRAFT_DE_RIJP)?.business_electricity_kwh ?? null;
        consumptionAreasLayer = L.geoJSON(result.data, {
            style: consumptionAreaStyle,
            onEachFeature: (feature, layer) => {
                // The district lies over its villages; a click must reach the village.
                if (feature.properties.spatial_unit_type === 'wijk') {
                    layer.options.interactive = false;
                    return;
                }
                layer.on({
                    mouseover: (event) => event.target.setStyle({ weight: 2.5, color: '#2f3640' }),
                    mouseout: (event) => consumptionAreasLayer.resetStyle(event.target),
                    click: (event) => {
                        updateConsumptionSidePanel(feature.properties);
                        map.fitBounds(event.target.getBounds(), { padding: [40, 40], maxZoom: 15 });
                    }
                });
            }
        });
        updateLayerStatus('consumption_areas', result.source);
    } catch (error) {
        console.error('Consumption area data load failed:', error);
        updateLayerStatus('consumption_areas', 'failed', error.message);
        const control = document.getElementById('r-consumption-areas');
        control.disabled = true;
        control.parentElement.title = 'Consumption map layer is unavailable';
    }

    try {
        const result = await Pc6MapData.loadGridLinesFeatureCollection(fetch);
        ['lv', 'mv', 'hv'].forEach((voltageLevel) => {
            gridLineLayers[voltageLevel] = L.geoJSON(result.data, {
                renderer: gridCanvasRenderer,
                filter: (feature) => feature.properties.voltage_level === voltageLevel,
                style: gridLineStyle,
                onEachFeature: (feature, layer) => {
                    layer.on({
                        mouseover: (event) => event.target.setStyle({ weight: 6 }),
                        mouseout: (event) => event.target.setStyle(gridLineStyle(feature)),
                        click: (event) => {
                            updateGridLineSidePanel(feature.properties);
                            map.fitBounds(event.target.getBounds(), { padding: [40, 40], maxZoom: 18 });
                        }
                    });
                }
            });
        });
        updateLayerStatus('grid_lines', result.source);
    } catch (error) {
        console.error('Grid lines data load failed:', error);
        updateLayerStatus('grid_lines', 'failed', error.message);
        ['grid-lv-lines', 'grid-mv-lines', 'grid-hv-lines'].forEach((id) => {
            const control = document.getElementById(id);
            control.disabled = true;
            control.parentElement.title = 'Grid lines layer is unavailable';
        });
    }

    try {
        const result = await Pc6MapData.loadGridTransformersFeatureCollection(fetch);
        ['lv_mv', 'mv_hv'].forEach((transformerType) => {
            gridTransformerLayers[transformerType] = L.geoJSON(result.data, {
                filter: (feature) => feature.properties.transformer_type === transformerType,
                pointToLayer: (feature, latlng) => L.circleMarker(
                    latlng,
                    gridTransformerStyle(feature)
                ),
                onEachFeature: (feature, layer) => {
                    layer.on({
                        mouseover: (event) => event.target.setStyle({ weight: 4 }),
                        mouseout: (event) => event.target.setStyle(gridTransformerStyle(feature)),
                        click: (event) => {
                            updateGridTransformerSidePanel(feature.properties);
                            map.setView(event.target.getLatLng(), Math.max(map.getZoom(), 17));
                        }
                    });
                }
            });
        });
        updateLayerStatus('grid_transformers', result.source);
    } catch (error) {
        console.error('Grid transformer data load failed:', error);
        updateLayerStatus('grid_transformers', 'failed', error.message);
        ['grid-lv-mv-transformers', 'grid-mv-hv-transformers'].forEach((id) => {
            const control = document.getElementById(id);
            control.disabled = true;
            control.parentElement.title = 'Grid transformer layer is unavailable';
        });
    }
    try {
        const result = await Pc6MapData.loadGridLvMvReachFeatureCollection(fetch);
        gridLvMvReachLayer = L.geoJSON(result.data, {
            renderer: gridCanvasRenderer,
            style: gridReachStyle,
            onEachFeature: (feature, layer) => {
                layer.on({
                    mouseover: (event) => event.target.setStyle({ weight: 4, fillOpacity: 0.22 }),
                    mouseout: (event) => event.target.setStyle(gridReachStyle(feature)),
                    click: (event) => {
                        updateGridReachSidePanel(feature.properties, 'LV/MV');
                        map.fitBounds(event.target.getBounds(), { padding: [40, 40] });
                    }
                });
            }
        });
        updateLayerStatus('grid_lv_mv_transformer_reach', result.source);
    } catch (error) {
        console.error('Grid LV/MV transformer reach load failed:', error);
        updateLayerStatus('grid_lv_mv_transformer_reach', 'failed', error.message);
        const control = document.getElementById('grid-lv-mv-reach');
        control.disabled = true;
        control.parentElement.title = 'LV/MV transformer reach layer is unavailable';
    }


    try {
        const result = await Pc6MapData.loadWindTurbinesFeatureCollection(fetch);
        windTurbinesLayer = L.geoJSON(result.data, {
            pointToLayer: (feature, latlng) => L.circleMarker(latlng, windTurbineStyle(feature)),
            onEachFeature: (feature, layer) => {
                layer.on({
                    mouseover: (event) => event.target.setStyle({ weight: 4 }),
                    mouseout: (event) => event.target.setStyle(windTurbineStyle(feature)),
                    click: (event) => {
                        updateWindTurbineSidePanel(feature.properties);
                        map.setView(event.target.getLatLng(), Math.max(map.getZoom(), 15));
                    }
                });
            }
        });
        updateLayerStatus('public_wind_turbines', result.source);
    } catch (error) {
        console.error('Wind turbine data load failed:', error);
        updateLayerStatus('public_wind_turbines', 'failed', error.message);
        const control = document.getElementById('r-wind-turbines');
        control.disabled = true;
        control.parentElement.title = 'Wind turbine layer is unavailable';
    }

    await Promise.all(Pc6MapData.HEAT_LAYER_IDS.map(async (layerId) => {
        try {
            const result = await Pc6MapData.loadHeatFeatureCollection(fetch, layerId);
            heatFeatureCollections[layerId] = result.data;
            HeatVisualization.HEAT_VIEW_IDS
                .filter((viewId) => HeatVisualization.sourceLayerId(viewId) === layerId)
                .forEach((viewId) => {
                    const viewCollection = HeatVisualization.viewCollection(
                        viewId,
                        result.data
                    );
                    heatMapLayers[viewId] = createHeatMapLayer(layerId, viewCollection);
                });
            updateHeatEvidenceSummary();
            updateLayerStatus(layerId, result.source);
        } catch (error) {
            console.error(`${layerId} data load failed:`, error);
            updateLayerStatus(layerId, 'failed', error.message);
            document.querySelectorAll(`[data-heat-source="${layerId}"]`)
                .forEach((control) => {
                    control.disabled = true;
                    control.checked = false;
                    control.parentElement.title = 'Layer unavailable';
                });
        }
    }));

    setActiveMapLayer();
}

// Search Logic
function searchPostcode() {
    const field = document.getElementById('search-input');
    const input = field.value.replace(/\s+/g, '').toUpperCase();
    if (!pc6Layer) return;
    const layer = pc6Layer.getLayers().find((candidate) => (
        String(candidate.feature.properties.postcode6 || '').replace(/\s+/g, '').toUpperCase() === input
    ));
    field.setCustomValidity(layer ? '' : 'This postcode is not on the map.');
    if (!layer) {
        field.reportValidity();
        return;
    }
    map.fitBounds(layer.getBounds(), { padding: [40, 40], maxZoom: 17 });
    if (hasElectrificationPanel && activeSidePanel === 'scenario') {
        addElectrificationPostcode(input);
        return;
    }
    updateSidePanel(layer.feature.properties);
    layer.setStyle({ weight: 3, color: '#1e272e', fillOpacity: 0.8 });
}

// Update Legend
function updateLegend() {
    const existing = document.querySelector('.leaflet-control.legend');
    if (existing) existing.remove();

    const legend = L.control({position: 'bottomright'});

    legend.onAdd = function () {
        const div = L.DomUtil.create('div', 'info legend');
        if (currentMetric === 'heating_method') {
            div.innerHTML = '<div class="legend-title">LARGEST GROUP OF HOMES BY HEATING</div>'
                + [...HeatingMethod.METHODS, { label: 'Not available', color: HeatingMethod.NO_DATA_COLOR }]
                    .map(({ label, color }) => `<i style="background:${color}"></i> ${label}<br>`).join('');
            return div;
        }
        if (currentMetric === 'energy_profiles') {
            const number = (mwh) => mwh.toLocaleString('nl-NL');
            div.innerHTML = '<div class="legend-title">ELECTRICITY TAKEN (MWh/YEAR)</div>'
                + EnergyProfiles.CLASSES.map(([limit, color], i, all) => {
                    const from = i ? all[i - 1][0] : 0;
                    return `<i style="background:${color}"></i> ${limit === Infinity ? `${number(from)} or more` : `${number(from)} to ${number(limit)}`}<br>`;
                }).join('') + `<i style="background:${EnergyProfiles.NO_DATA_COLOR}"></i> Not available<br>`;
            return div;
        }
        if (currentMetric === 'large_users') {
            div.innerHTML = largeUsersLegend();
            return div;
        }
        if (currentMetric === 'grid_network') {
            div.innerHTML = '<div class="legend-title">ELECTRICITY GRID</div>';
            const entries = [
                ['grid-lv-lines', '#c43d4f', 'LV lines'],
                ['grid-mv-lines', '#2378a7', 'MV lines'],
                ['grid-hv-lines', '#24292e', 'HV lines'],
                ['grid-lv-mv-transformers', '#7651a8', 'LV / MV transformers'],
                ['grid-mv-hv-transformers', '#e58c2c', 'MV / HV transformers'],
                ['grid-lv-mv-reach', '#7a4c9f', 'LV / MV reach (PC6 shares, model estimate)']
            ];
            entries.filter(([id]) => gridControlChecked(id)).forEach(([, color, label]) => {
                div.innerHTML += `<i style="background:${color}"></i> ${label}<br>`;
            });
            if (gridControlChecked('grid-lv-mv-reach')) {
                div.innerHTML += '<i style="background:#9ca3af;opacity:0.5"></i> Reach: no station determined<br>';
            }
            if (gridControlChecked('grid-capacity-areas')) {
                div.innerHTML += '<div class="legend-title">SUPPLY AREAS (CAPACITY MAP)</div>';
                [...voedingsgebiedColors.keys()].forEach((id) => {
                    div.innerHTML += `<i style="background:${voedingsgebiedColor(id)};opacity:0.6"></i> ${escapeHtml(id)}<br>`;
                });
                div.innerHTML += '<i style="background:#d1d5db"></i> Different areas for use and feed-in<br>';
                div.innerHTML += '<i style="background:#9ca3af;opacity:0.5"></i> No supply area published<br>';
            }
            if (selectedGridLayers().length === 0) {
                div.innerHTML += 'No grid components selected';
            }
            return div;
        }
        if (currentMetric === 'public_wind_turbines') {
            div.innerHTML = '<div class="legend-title">WIND TURBINES</div>';
            div.innerHTML += '<i style="background:#16856b"></i> Published position and capacity<br>';
            return div;
        }
        if (currentMetric === 'ev_chargers') {
            div.innerHTML = '<div class="legend-title">PUBLIC EV CHARGERS</div>';
            div.innerHTML += '<i class="point-legend" style="background:#008b8b"></i> Charging location<br>';
            const chargers = evChargersLayer ? evChargersLayer.getLayers().map((layer) => layer.feature.properties) : [];
            const points = chargers.reduce((sum, prop) => sum + Number(prop.connector_count || 0), 0);
            if (chargers.length) {
                div.innerHTML += `<div class="legend-note">${chargers.length.toLocaleString('nl-NL')} locations with
                    ${points.toLocaleString('nl-NL')} charge points in the municipality of Alkmaar on
                    ${formatDate(chargers[0].source_retrieved_at)}. Until December 2026 this map showed another area, so the
                    numbers cannot be compared with before.</div>`;
            }
            return div;
        }
        if (currentMetric === 'heat_network') {
            const selected = new Set(selectedHeatViewIds());
            div.innerHTML = '<div class="legend-title">DISTRICT HEATING</div>';
            if (selected.has('reported_neighbourhood_heat_consumers')) {
                div.innerHTML += '<i class="heat-gradient"></i> Homes with district heating, CBS 2024 (0-100%)<br>';
            }
            const allocated = selected.has('allocated_pc6_heat_consumers');
            const doubtful = selected.has('conflicting_pc6_heat_consumers');
            if (allocated || doubtful) {
                div.innerHTML += '<i style="background:#084594"></i> Estimate: very low gas use<br>';
                div.innerHTML += '<i style="background:#4292c6"></i> Estimate: low gas use<br>';
                div.innerHTML += '<i style="background:#c6dbef"></i> Estimate: no evidence in the postcode<br>';
            }
            if (allocated) {
                div.innerHTML += '<i class="heat-outline-support"></i> Gas connections fit<br>';
                div.innerHTML += '<i class="heat-outline-inconclusive"></i> Gas connections not clear<br>';
            }
            if (doubtful) div.innerHTML += '<i class="heat-outline-conflict"></i> Doubtful: homes still use gas<br>';
            if (selected.has('unallocated_pc6_heat_signals')) {
                div.innerHTML += '<i style="background:#fdbb30"></i> Low gas use, no known heat network<br>';
            }
            if (selected.has('excluded_electric_heating_pc6')) {
                div.innerHTML += '<i style="background:#9e9ac8"></i> Possibly electric heating<br>';
            }
            if (selected.has('registered_heat_network_developments')) {
                div.innerHTML += '<i class="heat-development"></i> Heat network in development<br>';
            }
            if (selected.has('documented_actual_heat_sources')) {
                div.innerHTML += '<i class="point-legend" style="background:#cb181d"></i> Heat source in use<br>';
            }
            if (selected.has('documented_large_heat_consumers')) {
                div.innerHTML += '<i class="point-legend" style="background:#2171b5"></i> Large heat user (example)<br>';
            }
            if (selected.has('potential_heat_sources')) {
                div.innerHTML += '<i class="point-legend" style="background:#238b45"></i> Possible heat source (rough estimate)<br>';
            }
            if (selected.size === 0) div.innerHTML += 'Nothing selected';
            return div;
        }
        if (currentMetric === 'consumption_areas') {
            const grades = [0, 1000000, 3000000, 7500000, 15000000, 30000000];
            div.innerHTML = '<div class="legend-title">MODELLED ELECTRICITY USE, TOTAL OF THE AREA (MILLION kWh/YEAR)</div>';
            grades.forEach((grade, index) => {
                const upper = grades[index + 1];
                const million = (value) => (value / 1000000).toLocaleString('nl-NL');
                const label = `${million(grade)}${upper ? `–${million(upper)}` : '+'}`;
                div.innerHTML += `<i style="background:${getConsumptionColor(grade + 1)}"></i> ${label}<br>`;
            });
            div.innerHTML += '<i style="outline:2px dashed #d9480f;outline-offset:-2px"></i> Incomplete: only homes or only companies<br>';
            div.innerHTML += '<i style="outline:2px dashed #3f2b63;outline-offset:-2px"></i> District of Graft-De Rijp<br>';
            return div;
        }
        const isPvCapacity = currentMetric === 'pv_capacity';
        const grades = isPvCapacity ? [0, 1000, 3000, 7500, 15000, 25000] :
            currentMetric === 'gas' ? [0, 400, 600, 800, 1000, 1200, 1500] :
            [0, 1500, 2000, 2500, 3000, 3500, 4000];
        const title = isPvCapacity ? 'SOLAR PANELS, ESTIMATED CAPACITY (kWp)' :
            currentMetric === 'gas' ? 'AVERAGE GAS USE PER CONNECTION (m³/YEAR)' : 'AVERAGE ELECTRICITY FROM THE GRID PER CONNECTION (kWh/YEAR)';
        
        div.innerHTML = `<div style="margin-bottom:8px; font-weight:700; font-size:9px;">${title}</div>`;
        
        grades.forEach((g, i) => {
            const color = isPvCapacity ? getPvColor(g + 1) : getColor(g + 1, currentMetric);
            div.innerHTML += `<i style="background:${color}"></i> ${g.toLocaleString('nl-NL')}${grades[i+1] ? '&ndash;'+grades[i+1].toLocaleString('nl-NL') : '+'}<br>`;
        });
        if (isPvCapacity) div.innerHTML += '<i style="outline:2px dashed #d9480f;outline-offset:-2px"></i> Without homes (not published)<br>';
        const missing = !isPvCapacity && pc6Layer?.getLayers().some((l) => pc6Value(l.feature.properties) === null);
        if (!isPvCapacity && pc6Layer?.getLayers().some((l) => hasNoGas(l.feature.properties))) {
            div.innerHTML += `<i style="background:${NO_GAS_COLOR};outline:1px solid #9b9b9b;outline-offset:-1px"></i> No gas connection<br>`;
        }
        if (missing) div.innerHTML += '<i style="background:#c3c8d2"></i> Not available<br>';
        if (!isPvCapacity) div.innerHTML += `<div class="legend-note">Standard yearly use, ${region.energyYear}</div>`;
        if (!isPvCapacity && region.pc6Coverage) div.innerHTML += `<div class="legend-note">${region.pc6Coverage}</div>`;
        return div;
    };
    legend.addTo(map);
    document.getElementById('legend-inline').innerHTML = legend.getContainer().innerHTML;
}

// Which postcodes share one average, and how few connections it can come from (data/<region>_energy_rows.json).
let energyRows = null;
if (region.energyRows) {
    fetch(region.energyRows).then((response) => (response.ok ? response.json() : null)).then((rows) => { energyRows = rows; })
        .catch((error) => console.warn('No information on shared averages:', error));
}

function energyRowNote(postcode6) {
    const rows = Object.entries(energyRows?.postcodes[String(postcode6).replace(' ', '')] || {});
    if (!rows.length) return '';
    const parts = rows.map(([name, [from, to, count]]) => `${name === 'gas' ? 'Gas' : 'Electricity'}: ${from === to
        ? `average of ${count} connections` : `one average for ${from} to ${to} together, ${count} connections`}.`);
    const few = rows.some(([, [, , count]]) => count < 20);
    return `<p class="electrification-note">${parts.map(escapeHtml).join('<br>')}${few
        ? '<br>With so few connections, one large user can change the average strongly.' : ''}</p>`;
}

function updateSidePanel(prop) {
    const formatNum = (value) => Math.round(value || 0).toLocaleString('nl-NL');
    const formatPublished = (value, unit) => (value === null || value === undefined
        ? 'Not available' : `${formatNum(value)} ${unit}`);
    const sourceLabel = pc6LayerSource === 'geoserver_wfs'
        ? 'GeoServer WFS' : 'Static GeoJSON fallback';

    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(prop.postcode6)}</div>
        <div class="column-header">Average per connection, per year (standard use, ${region.energyYear})</div>
        <div class="data-group">
            <div class="data-label">Gas</div>
            <div class="data-value">${prop.p6_gasm3_2023 === 0 ? 'No gas connection' : formatPublished(prop.p6_gasm3_2023, 'm³')}</div>
        </div>
        <div class="data-group">
            <div class="data-label">Electricity taken from the grid</div>
            <div class="data-value">${formatPublished(prop.p6_kwh_2023, 'kWh')}</div>
        </div>
        <div class="data-group">
            <div class="data-label">Fed into the grid, average of all connections</div>
            <div class="data-value">${formatPublished(prop.p6_kwh_productie_2023, 'kWh')}</div>
        </div>

        ${energyRowNote(prop.postcode6)}
        ${qualityMarkup(prop, 2)}

        <div class="pv-provenance">
            <strong>METHODOLOGY</strong><br>
            Geometry: CBS ${region.pc6Year || 2021} PC6 boundaries.<br>
            Energy: ${region.energySource}.<br>
            The figures are averages over the small connections of the postcode or of a range of postcodes, not the total
            of the postcode. Large connections, such as shared boilers and large companies, are not included. Solar
            power that is used directly is in neither electricity figure, so homes with solar panels use more electricity
            than is shown here.<br>
            Gas is the standard yearly use: the use in a year with average weather. It also counts small businesses. It can
            therefore differ from the gas figure of CBS, which is for homes in one real year. The scenario uses the weather
            of one year: its gas use is about 10% lower than on this map in the mild year 2023, and about 4% higher in the cold
            year 2012.
            ${region.gasNote || ''} ${region.gasCheck || ''}<br>
            ${region.feedInNote ? `${region.feedInNote}<br>` : ''}
            Source: ${sourceLabel}.
        </div>
    `;
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    })[character]);
}

function updatePvSidePanel(prop) {
    const formatNum = (value) => Number(value || 0).toLocaleString('nl-NL', {
        maximumFractionDigits: 1
    });

    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(prop.buurt_name)}</div>
        <div class="feature-identifier">${escapeHtml(prop.cbs_buurt_code)}</div>

        <div class="data-grid pv-capacity-grid">
            <div class="data-column">
                <div class="column-header">Installed capacity</div>
                <div class="data-group">
                    <div class="data-label">${isPvWithoutHomes(prop) ? 'Companies only (homes not published)' : 'Homes and companies'}</div>
                    <div class="data-value">${formatNum(prop.pv_capacity_kwp)} kWp</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Homes</div>
                    <div class="data-value">${isPvWithoutHomes(prop) ? 'Not available' : `${formatNum(prop.residential_kwp_real)} kWp`}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Companies</div>
                    <div class="data-value">${formatNum(prop.commercial_kwp_derived)} kWp</div>
                </div>
            </div>
        </div>

        ${qualityMarkup(prop)}

        <div class="pv-provenance">
            <strong>MODEL-ESTIMATED PV CAPACITY</strong><br>
            Homes: CBS figures per neighbourhood of 2022, scaled to the total of Alkmaar in 2025. Companies: the total of
            Alkmaar in 2025 (CBS), spread over the neighbourhoods by roof area.
            ${isPvWithoutHomes(prop) ? 'CBS does not publish the panels of homes here, so the real total is higher or equal.' : ''}<br>
            Model version: ${escapeHtml(prop.model_version)}<br>
            <a href="/models/pv/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

const QUALITY_LABELS = Object.freeze({
    0: 'not known, or based on assumptions only', 1: 'limited, many assumptions', 2: 'fairly complete, some assumptions',
    3: 'complete'
});

// The models describe this score in their own words and languages; the page uses one set.
function qualityMarkup(prop, fallback = 0, exception = '') {
    const score = Number(prop.datacompleetheid ?? fallback);
    return `
        <div class="feature-quality" data-level="${score}">
            <span class="quality-score">${score}/3</span>
            <span><strong>Data completeness</strong><br>${QUALITY_LABELS[score] || 'not assessed'}${exception}.
                This says how complete the data is, not how accurate the figures are.</span>
        </div>
    `;
}

function updateEvSidePanel(prop) {
    const formatNum = (value, digits = 0) => value == null
        ? 'Unknown'
        : Number(value).toLocaleString('nl-NL', { maximumFractionDigits: digits });
    const linked = Number(prop.linked_connector_count);
    const missing = Number(prop.unsupported_connector_count);
    const hasProfile = linked > 0;
    const share = hasProfile && missing > 0 ? ` (${linked} of ${linked + missing} charge points)` : '';
    const profileNote = !hasProfile
        ? 'There is no modelled demand for this location, because the model has no profile for its power. That does not mean'
            + ' that nobody charges here.<br>'
        : missing > 0 ? `The modelled demand is for ${linked} of the ${linked + missing} charge points; the model has no profile`
            + ' for the power of the others.<br>' : '';
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">Public EV charger</div>
        <div class="feature-identifier">${escapeHtml(prop.address || prop.source_feature_id)}</div>
        <div class="data-grid grid-component-grid">
            <div class="data-column">
                <div class="data-group">
                    <div class="data-label">Operator</div>
                    <div class="data-value">${escapeHtml(prop.operator_name || 'Unknown')}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Charge points</div>
                    <div class="data-value">${formatNum(prop.connector_count)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Maximum connector power</div>
                    <div class="data-value">${formatNum(prop.max_power_kw, 1)} kW</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Modelled annual demand</div>
                    <div class="data-value">${hasProfile ? `${formatNum(prop.modeled_annual_energy_kwh)} kWh${share}` : 'Not available'}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Modelled annual peak</div>
                    <div class="data-value">${hasProfile ? `${formatNum(prop.modeled_annual_peak_kw, 1)} kW${share}` : 'Not available'}</div>
                </div>
            </div>
        </div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>PUBLIC CHARGER INVENTORY</strong><br>
            ${profileNote}
            Locations and charge points on ${formatDate(prop.source_retrieved_at)}; chargers can have been added or removed
            since. The page does not show which charge points are free.<br>
            The demand is a modelled scenario with the electric cars expected in 2030. It is not the use of today and not
            measured.<br>
            Model version: ${escapeHtml(prop.model_version)}<br>
            <a href="/models/ev/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

function updateConsumptionSidePanel(prop) {
    const formatEnergy = (value) => value == null
        ? 'Not available'
        : `${Number(value).toLocaleString('nl-NL', { maximumFractionDigits: 0 })} kWh/year`;
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(prop.name)}</div>
        <div class="feature-identifier">${escapeHtml(prop.spatial_unit_code)} · Neighbourhood</div>
        <div class="data-grid consumption-grid">
            <div class="data-column">
                <div class="column-header">Annual electricity</div>
                <div class="data-group">
                    <div class="data-label">${isHomesOnly(prop) ? 'Homes only, companies not known'
                        : isCompaniesOnly(prop) ? 'Companies only, homes not known' : 'Homes and companies'}</div>
                    <div class="data-value">${formatEnergy(
                        prop.annual_electricity_consumption_kwh ?? prop.annual_electricity_kwh
                    )}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Homes</div>
                    <div class="data-value">${formatEnergy(prop.residential_electricity_kwh || null)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Companies</div>
                    <div class="data-value">${formatEnergy(prop.business_electricity_kwh || null)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Of which services and shops</div>
                    <div class="data-value">${formatEnergy(isHomesOnly(prop) ? null : prop.services_commerce_electricity_kwh)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Of which industry and unknown</div>
                    <div class="data-value">${formatEnergy(isHomesOnly(prop) ? null : prop.unknown_industrial_business_electricity_kwh)}</div>
                </div>
            </div>
        </div>
        <div id="model-comparison"></div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>CONSUMPTION MODEL</strong><br>
            Reference period: ${escapeHtml(prop.source_reference_period)}<br>
            Method: ${escapeHtml(CONSUMPTION_METHODS[isHomesOnly(prop) ? 'residential_anchor_geometry_completion_v1' : prop.allocation_method] || String(prop.allocation_method).replaceAll('_', ' '))}<br>
            ${isHomesOnly(prop) && graftCompaniesKwh !== null && String(prop.spatial_unit_code).startsWith('BU036110')
        ? `Companies of all villages of Graft-De Rijp together: ${formatEnergy(graftCompaniesKwh)}. This is not included above.<br>` : ''}
            <a href="/models/consumption/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
    if (region.profiles) {
        showModelComparison(document.getElementById('model-comparison'), prop.spatial_unit_code,
            Number(prop.annual_electricity_consumption_kwh ?? prop.annual_electricity_kwh), region.profiles);
    }
}

function updateGridLineSidePanel(prop) {
    const length = prop.length_km == null
        ? 'Unknown'
        : `${Number(prop.length_km).toLocaleString('nl-NL', { maximumFractionDigits: 3 })} km`;
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">Grid line</div>
        <div class="feature-identifier">${escapeHtml(prop.component_id)}</div>
        <div class="data-grid grid-component-grid">
            <div class="data-column">
                <div class="data-group">
                    <div class="data-label">Voltage level</div>
                    <div class="data-value">${escapeHtml(String(prop.voltage_level).toUpperCase())}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Component type</div>
                    <div class="data-value">${escapeHtml(prop.component_type)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Length</div>
                    <div class="data-value">${escapeHtml(length)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Serving transformer</div>
                    <div class="data-value compact-value">${escapeHtml(prop.serving_transformer_id || 'Not uniquely assigned')}</div>
                </div>
            </div>
        </div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>GRID TOPOLOGY SNAPSHOT</strong><br>
            Evidence: ${escapeHtml(prop.evidence_status)}<br>
            Grid data: ${escapeHtml(prop.grid_data_version)}<br>
            <a href="/models/grid/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

function updateGridTransformerSidePanel(prop) {
    // The grid model gives every LV/MV transformer the same standard size; the real one is not published.
    const isAssumed = prop.transformer_type === 'lv_mv' && prop.rated_power_kva != null;
    const rating = prop.rated_power_kva == null
        ? 'Unknown'
        : `${Number(prop.rated_power_kva).toLocaleString('nl-NL')} kVA${isAssumed ? ' (assumed)' : ''}`;
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">Grid transformer</div>
        <div class="feature-identifier">${escapeHtml(prop.component_id)}</div>
        <div class="data-grid grid-component-grid">
            <div class="data-column">
                <div class="data-group">
                    <div class="data-label">Transformer type</div>
                    <div class="data-value">${escapeHtml(String(prop.transformer_type).toUpperCase().replace('_', '/'))}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Rated power</div>
                    <div class="data-value">${escapeHtml(rating)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Primary / secondary</div>
                    <div class="data-value">${escapeHtml(prop.primary_nominal_voltage_kv ?? '?')} / ${escapeHtml(prop.secondary_nominal_voltage_kv ?? '?')} kV</div>
                </div>
            </div>
        </div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>ABOUT THIS DATA</strong><br>
            ${isAssumed ? `The model uses the same standard size for every LV/MV transformer. The real size is not known, so do
            not use this figure to judge whether there is room.<br>` : ''}
            Grid data: ${escapeHtml(prop.grid_data_version)}<br>
            <a href="/models/grid/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

function parseReachShares(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== 'string' || value.length === 0) return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
        console.warn('Invalid ranked transformer shares:', error);
        return [];
    }
}

function formatReachShare(value) {
    if (value == null || value === '') return 'Not applicable';
    const numeric = Number(value);
    return Number.isFinite(numeric)
        ? `${numeric.toLocaleString('nl-NL', { maximumFractionDigits: 1 })}%`
        : 'Not applicable';
}

function updateGridReachSidePanel(prop, level) {
    if (prop.assignment_status === 'unavailable') {
        openFeaturePanel().innerHTML = `
            <div class="pc6-header">${escapeHtml(prop.pc6_id)}</div>
            <div class="feature-identifier">${escapeHtml(level)} transformer reach</div>
            <div class="compact-value">Grid could not determine the ${escapeHtml(level)} station for this PC6.</div>
            ${qualityMarkup(prop)}
            <div class="pv-provenance">
                Grid data: ${escapeHtml(prop.grid_data_version)}<br>
                <a href="/models/grid/metadata" target="_blank" rel="noopener">Model metadata</a>
            </div>
        `;
        return;
    }
    const shares = parseReachShares(prop.ranked_shares ?? prop.ranked_shares_json);
    const dominantName = prop.dominant_transformer_name || prop.dominant_transformer_id;
    const runnerUpName = prop.runner_up_transformer_name || prop.runner_up_transformer_id;
    const matchedLength = prop.matched_lv_cable_length_m == null
        ? 'Not available'
        : `${Number(prop.matched_lv_cable_length_m).toLocaleString('nl-NL', {
            maximumFractionDigits: 1
        })} m`;
    const evidence = prop.fallback_used
        ? `Nearest LV bus (${Number(prop.fallback_distance_m || 0).toLocaleString('nl-NL', {
            maximumFractionDigits: 1
        })} m)`
        : 'LV cable length inside PC6';
    const ambiguity = prop.is_ambiguous
        ? 'Close result'
        : prop.has_overlap ? 'Multiple shares, clear leader' : 'Single transformer';
    const sharesMarkup = shares.map((share) => `
        <div class="reach-share-row">
            <span>${escapeHtml(share.transformer_name || share.transformer_id)}</span>
            <strong>${formatReachShare(share.share_percent)}</strong>
        </div>
    `).join('');

    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(prop.pc6_id)}</div>
        <div class="feature-identifier">${escapeHtml(level)} transformer reach</div>
        <div class="data-grid grid-component-grid">
            <div class="data-column">
                <div class="data-group">
                    <div class="data-label">Dominant transformer</div>
                    <div class="data-value compact-value">${escapeHtml(dominantName)}</div>
                    <div class="share-value">${formatReachShare(prop.dominant_transformer_share_percent)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Runner-up</div>
                    <div class="data-value compact-value">${escapeHtml(runnerUpName || 'None')}</div>
                    <div class="share-value">${formatReachShare(prop.runner_up_transformer_share_percent)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Assignment evidence</div>
                    <div class="data-value compact-value">${escapeHtml(evidence)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Matched LV cable</div>
                    <div class="data-value">${escapeHtml(matchedLength)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Share confidence</div>
                    <div class="data-value compact-value">${escapeHtml(ambiguity)}</div>
                </div>
            </div>
        </div>
        <div class="reach-shares">
            <div class="data-label">All absolute PC6 shares</div>
            ${sharesMarkup || '<div class="compact-value">No share breakdown available</div>'}
        </div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>PC6-BASED MODEL ASSIGNMENT</strong><br>
            ${escapeHtml(level)} shares are direct fractions of the original PC6 polygon.<br>
            Grid data: ${escapeHtml(prop.grid_data_version)}<br>
            <a href="/models/grid/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

function formatMw(value) {
    return value == null
        ? 'Not published'
        : `${Number(value).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} MW`;
}

function capacityDirectionMarkup(prop, direction, label) {
    return `
        <div class="data-column">
            <div class="data-group">
                <div class="data-label">${label}: supply area</div>
                <div class="data-value compact-value">${escapeHtml(prop[`${direction}_service_area_name`] || prop[`${direction}_service_area_id`] || 'None')}</div>
            </div>
            <div class="data-group">
                <div class="data-label">Transport capacity, existing / needed</div>
                <div class="data-value">${escapeHtml(formatMw(prop[`existing_transport_capacity_${direction}_mw`]))} / ${escapeHtml(formatMw(prop[`required_transport_capacity_${direction}_mw`]))}</div>
            </div>
            <div class="data-group">
                <div class="data-label">Waiting list</div>
                <div class="data-value">${escapeHtml(formatMw(prop[`queue_${direction}_mw`]))} (${escapeHtml(prop[`unique_requests_${direction}`] ?? '?')} requests)</div>
            </div>
            <div class="data-group">
                <div class="data-label">Expected to be solved (grid operator / TenneT)</div>
                <div class="data-value">${escapeHtml(prop[`year_solved_${direction}`] || '?')} / ${escapeHtml(prop[`tennet_year_solved_${direction}`] || '?')}</div>
            </div>
        </div>
    `;
}

function updateGridCapacitySidePanel(prop) {
    const available = prop.assignment_status === 'available';
    const split = available && voedingsgebiedId(prop) === null;
    const congestionLink = prop.congestion_url && /^https:\/\//.test(prop.congestion_url)
        ? `<a href="${escapeHtml(prop.congestion_url)}" target="_blank" rel="noopener">Congestion information of ${escapeHtml(prop.rnb || '')}</a><br>`
        : '';
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(prop.pc6_id)}</div>
        <div class="feature-identifier">Supply area (voedingsgebied) of this postcode</div>
        ${available ? '<p class="electrification-warning">These figures are for the whole supply area, not for this postcode.</p>' : ''}
        ${split ? '<div class="compact-value">Use and feed-in belong to different supply areas, or one of the two is missing.</div>' : ''}
        ${available ? `
        <div class="data-grid grid-component-grid">
            ${capacityDirectionMarkup(prop, 'withdrawal', 'Use')}
            ${capacityDirectionMarkup(prop, 'injection', 'Feed-in')}
        </div>` : `
        <div class="compact-value">The capacity map has no supply area for this postcode.</div>`}
        ${qualityMarkup(prop, 0, available && prop.existing_transport_capacity_withdrawal_mw == null
        ? ', except the capacity of the station' : '')}
        <div class="pv-provenance">
            <strong>CAPACITY MAP OF THE GRID OPERATORS</strong><br>
            Grid operator: ${escapeHtml(prop.rnb || 'unknown')}<br>
            Year: ${escapeHtml(prop.source_reference_period || '?')}${prop.source_retrieved_at
        ? `, read on ${escapeHtml(new Date(prop.source_retrieved_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}` : ''}<br>
            ${escapeHtml(region.mapNote || '')}<br>
            ${congestionLink}
            Grid data: ${escapeHtml(prop.grid_data_version)}<br>
            <a href="/models/grid/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

function updateWindTurbineSidePanel(prop) {
    const capacity = prop.capacity_kw == null
        ? 'Unknown'
        : `${Number(prop.capacity_kw).toLocaleString('nl-NL')} kW`;
    const annualEnergy = prop.modeled_annual_energy_kwh == null
        ? 'Not available'
        : `${Math.round(Number(prop.modeled_annual_energy_kwh)).toLocaleString('nl-NL')} kWh`;
    const capacityFactor = prop.modeled_capacity_factor == null
        ? 'Not available'
        : `${(Number(prop.modeled_capacity_factor) * 100).toLocaleString('nl-NL', { maximumFractionDigits: 1 })}%`;
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">Wind turbine</div>
        <div class="feature-identifier">${escapeHtml(prop.feature_id)}</div>
        <div class="data-grid grid-component-grid">
            <div class="data-column">
                <div class="data-group">
                    <div class="data-label">Published capacity</div>
                    <div class="data-value">${escapeHtml(capacity)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Hub / rotor</div>
                    <div class="data-value">${escapeHtml(prop.hub_height_m ?? '?')} / ${escapeHtml(prop.rotor_diameter_m ?? '?')} m</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Modelled energy, wind of ${escapeHtml(prop.modeled_profile_year || 'unknown year')}</div>
                    <div class="data-value compact-value">${escapeHtml(annualEnergy)}</div>
                </div>
                <div class="data-group">
                    <div class="data-label">Modelled capacity factor</div>
                    <div class="data-value">${escapeHtml(capacityFactor)}</div>
                </div>
            </div>
        </div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>ENERGY IS MODELLED, NOT MEASURED</strong><br>
            Based on a general power curve. Wake losses, downtime and switching off are not included, so the real energy
            can differ. Position and capacity come from an inventory of RIVM.<br>
            Inventory of ${formatDate(prop.source_reference_period)}<br>
            <a href="/models/wind/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

function formatHeatValue(value, unit) {
    if (value === null || value === undefined || value === '') return 'Not available';
    const rendered = typeof value === 'number'
        ? value.toLocaleString('nl-NL', { maximumFractionDigits: 2 })
        : HEAT_WORDS[value] || String(value).replaceAll('_', ' ');
    return `${rendered}${unit}`;
}

function updateHeatSidePanel(layerId, prop) {
    const config = HEAT_LAYER_UI[layerId];
    const rows = config.fields.map(([field, label, unit]) => `
        <div class="data-group">
            <div class="data-label">${escapeHtml(label)}</div>
            <div class="data-value compact-value">${escapeHtml(field === 'status_date' ? formatDate(prop[field])
                : formatHeatValue(field === 'reference_year' && prop[field] ? String(prop[field]) : prop[field], unit))}</div>
        </div>
    `).join('');
    const evidenceStatus = formatHeatValue(prop.evidence_status, '');
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(config.title)}</div>
        <div class="feature-identifier">${escapeHtml(prop.feature_id)}</div>
        <div class="data-grid grid-component-grid">
            <div class="data-column">${rows}</div>
        </div>
        ${qualityMarkup(prop)}
        <div class="pv-provenance">
            <strong>ABOUT THIS DATA</strong><br>
            ${HEAT_LAYER_NOTES[layerId] ? `${HEAT_LAYER_NOTES[layerId]}<br>` : ''}
            Evidence: ${escapeHtml(evidenceStatus)}<br>
            Snapshot: ${escapeHtml(prop.model_snapshot_id || 'Unknown')}<br>
            <a href="/models/heat/metadata" target="_blank" rel="noopener">Model metadata</a>
        </div>
    `;
}

document.getElementById('search-btn').addEventListener('click', searchPostcode);
document.getElementById('search-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') searchPostcode();
});

document.querySelectorAll('input[name="layer"]').forEach(radio => {
    radio.addEventListener('change', (e) => {
        currentMetric = e.target.value;
        setActiveMapLayer(true);
        if (currentMetric === 'grid_network') showGridCapacityWhenLoaded();
        if (currentMetric === 'heating_method') ensureHeatingMethodLayer();
        if (currentMetric === 'energy_profiles') ensureEnergyProfilesLayer();
        if (currentMetric === 'large_users') ensureLargeUsersLayer();
    });
});

document.querySelectorAll('input[name="large-view"]').forEach((radio) => {
    radio.addEventListener('change', () => {
        largeView = radio.value;
        largeUsersLayer?.refresh();
        updateLegend();
    });
});

document.querySelectorAll('#grid-visibility input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('change', async () => {
        if (checkbox.id === 'grid-capacity-areas' && checkbox.checked) {
            await ensureGridCapacityLayer();
        }
        applyGridVisibility();
        updateLegend();
    });
});

document.querySelectorAll('[data-heat-view]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
        applyHeatVisibility();
        refreshLayerStatus();
        updateLegend();
    });
});

// Run
document.querySelectorAll('[data-side-panel]').forEach((tab) => {
    tab.addEventListener('click', () => showSidePanel(tab.dataset.sidePanel));
});
document.getElementById('search-input').addEventListener('input', (event) => {
    event.target.setCustomValidity('');
});
if (window.matchMedia('(max-width: 760px)').matches) {
    document.getElementById('controls').removeAttribute('open');
}
function initializeRegion() {
    const choice = document.getElementById('region-select');
    if (!choice || typeof Regions === 'undefined') return;
    choice.innerHTML = Object.values(Regions.REGIONS)
        .map(({ id, title }) => `<option value="${id}">${title}</option>`).join('');
    // A browser can restore an earlier choice after going back, so set it then too.
    const showCurrent = () => { choice.value = region.id; };
    window.addEventListener('pageshow', showCurrent);
    showCurrent();
    choice.addEventListener('change', () => { window.location.assign(Regions.REGIONS[choice.value].path); });
    document.title = `${region.title} Urban Energy Analytics`;
    document.querySelectorAll('input[name="layer"]').forEach((radio) => {
        radio.parentElement.hidden = !Regions.hasLayer(region, radio.value);
    });
}
initializeRegion();
if (hasElectrificationPanel) {
    initializeElectrificationPanel(() => pc6Layer?.setStyle(style));
}
loadMap();
