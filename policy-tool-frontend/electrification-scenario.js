(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.ElectrificationScenario = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const SERVICE = '/models/congestion';
    const MAX_POSTCODES = 1500;
    // From least to most station data. The server decides how far it goes.
    const VIEWS = Object.freeze(['added_load', 'metrics', 'full']);
    // Only the first two are missing from the heat totals.
    const REASONS = Object.freeze({
        no_address_data: 'not in the data',
        no_gas_data: 'gas use not published',
        no_published_supply_area: 'no known supply area, only in the totals'
    });

    function normalizePostcode(value) {
        return String(value ?? '').replace(/\s+/g, '').toUpperCase();
    }

    // Accepts any separators, and postcodes written as 1811AB or 1811 AB.
    function parsePostcodes(text) {
        const found = [];
        const rest = String(text ?? '').toUpperCase()
            .replace(/(?<![0-9A-Z])([1-9][0-9]{3})\s?([A-Z]{2})(?![0-9A-Z])/g, (_, digits, letters) => {
                found.push(digits + letters);
                return ' ';
            });
        const invalid = rest.split(/[\s,;]+/).filter(Boolean);
        return { postcodes: [...new Set(found)], invalid };
    }

    // `region` is null for the first region of the server.
    function allowedViews(metadata, region = null) {
        const all = metadata?.electrification_scenario;
        const scenario = region ? all?.regions?.[region] : all;
        if (scenario?.status !== 'available') return [];
        const last = VIEWS.indexOf(scenario.most_detailed_view);
        return VIEWS.slice(0, last + 1);
    }

    // The winters of the server, the coldest choice first; empty for a server before 0.9.0.
    function allowedWinters(metadata, region = null) {
        const all = metadata?.electrification_scenario;
        const winters = (region ? all?.regions?.[region] : all)?.winters ?? [];
        return [...winters].reverse().map(({ winter_id: id, weather_year: year }) => ({ id, year }));
    }

    // How many parts of the selection the server can compare; 0 for a server before 0.11.0.
    function maxGroups(metadata, region = null) {
        const all = metadata?.electrification_scenario;
        return (region ? all?.regions?.[region] : all)?.max_groups ?? 0;
    }

    function buildRequest(postcodes, { fraction, cop, view, region = null, winter = null, groups = null }) {
        const selected = [...new Set([...postcodes].map(normalizePostcode))].sort();
        if (!selected.length) throw new Error('Select at least one postcode.');
        if (selected.length > MAX_POSTCODES) {
            throw new Error(`Select at most ${MAX_POSTCODES} postcodes.`);
        }
        if (!(fraction >= 0 && fraction <= 1)) throw new Error('The share must be 0 to 100%.');
        if (!(cop >= 1 && cop <= 6)) throw new Error('The COP must be between 1 and 6.');
        if (!VIEWS.includes(view)) throw new Error('Unknown view.');
        return {
            postcodes: selected, electrified_fraction: fraction, cop, view, ...(region ? { region } : {}),
            ...(winter ? { winter } : {}),
            ...(groups ? { groups: groups.map(({ id, postcodes: own }) => ({ group_id: id, postcodes: own })) } : {})
        };
    }

    function errorMessage(status, payload) {
        if (status === 429) return 'Too many requests. Please wait a moment and try again.';
        const code = payload?.error?.code ?? payload?.code;
        if (code === 'SCENARIO_BUSY') return 'The server is busy. Try again in a few seconds.';
        if (code === 'SCENARIO_VIEW_NOT_ALLOWED') return 'This view is not available on this server.';
        if (status === 404 || status === 503) return 'This scenario is not available right now.';
        return `The scenario failed (${status}).`;
    }

    function excludedSummary(excluded) {
        const names = new Map();
        excluded.forEach(({ pc6, reason }) => names.set(reason, [...(names.get(reason) || []), pc6]));
        return [...names].map(([reason, list]) => `${list.slice(0, 12).join(', ')}${
            list.length > 12 ? ` and ${list.length - 12} more` : ''} (${REASONS[reason] || reason})`);
    }

    // The station load is modelled, so the hours are shown without false precision.
    function roundedHours(hours) {
        if (!(hours > 0)) return '0';
        if (hours < 1) return 'less than 1';
        const step = hours < 20 ? 1 : hours < 200 ? 10 : 50;
        return `about ${(Math.round(hours / step) * step).toLocaleString('nl-NL')}`;
    }

    // The waiting list and the capacities of a supply area on the capacity map; null when the map does not have the area.
    async function loadWaitingList(fetchImpl, areaId) {
        const filter = encodeURIComponent(`withdrawal_service_area_id='${String(areaId).replaceAll("'", "''")}'`);
        const { features } = await requestJson(fetchImpl, '/geoserver/rdp/ows?service=WFS&version=2.0.0&request=GetFeature'
            + `&typeNames=grid_capacity_limits&outputFormat=application%2Fjson&count=1&CQL_FILTER=${filter}`);
        const area = features?.[0]?.properties;
        return area ? {
            mw: area.queue_withdrawal_mw, requests: area.unique_requests_withdrawal, year: area.source_reference_period,
            present: area.existing_transport_capacity_withdrawal_mw, needed: area.required_transport_capacity_withdrawal_mw,
            solved: area.year_solved_withdrawal, solvedTennet: area.tennet_year_solved_withdrawal
        } : null;
    }

    // Postcodes in the totals that count as zero because the data has no gas connection for them.
    function noGasSummary(flagged, selected) {
        const count = (flagged || []).filter(({ flags }) => flags.includes('no_gas_connections')).length;
        if (!count) return '';
        if (selected === 1) return 'This postcode has no gas connection in the data and counts as zero.';
        return `${count} of the ${selected} selected postcodes ${count === 1 ? 'has' : 'have'} no gas connection in the data`
            + ` and ${count === 1 ? 'counts' : 'count'} as zero.`;
    }

    // Compares the load after the change with the limit, for every power factor in the answer. A cold spell can also
    // fall on the busiest days of the station; 'can' means that the load is only above the limit then, and in no winter
    // on its own dates.
    function limitState(area, winterId = null) {
        if (!area.congestion?.length) return null;
        const state = (above) => (!above.includes(true) ? 'within' : above.includes(false) ? 'depends' : 'above');
        const onItsDates = state(area.congestion.map((item) => item.after.hours > 0));
        const overload = area.winters?.find((winter) => winter.winter_id === winterId)?.busiest_days?.max_overload_mw;
        if (!overload) return onItsDates;
        const upper = state(overload.map((mw) => mw > 0));
        const aboveAnyway = onItsDates === 'above'
            || area.winters.some(({ after }) => after?.length && after.every(({ hours }) => hours > 0));
        return upper === 'above' && !aboveAnyway ? 'can' : upper;
    }

    // Local calendar days as UTC midnights, so a chart never shifts at a clock change.
    function dailyPoints(startDate, values) {
        const start = Date.parse(`${startDate}T00:00:00Z`);
        if (Number.isNaN(start)) throw new Error('The scenario has an invalid start date.');
        return values.map((y, day) => ({ x: start + day * 86400000, y }));
    }

    function quarterPoints(startTime, values) {
        const start = Date.parse(startTime);
        if (Number.isNaN(start)) throw new Error('The scenario has an invalid start time.');
        return values.map((y, i) => ({ x: start + i * 900000, y }));
    }

    async function requestJson(fetchImpl, url, options) {
        const response = await fetchImpl(url, options);
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) throw new Error(errorMessage(response.status, payload));
        return payload;
    }

    const loadMetadata = (fetchImpl) => requestJson(fetchImpl, `${SERVICE}/metadata`);
    const run = (fetchImpl, body) => requestJson(
        fetchImpl,
        `${SERVICE}/scenarios/electrification`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        }
    );

    return {
        VIEWS, normalizePostcode, parsePostcodes, allowedViews, allowedWinters, maxGroups, buildRequest, errorMessage,
        excludedSummary, roundedHours, loadWaitingList, noGasSummary, limitState, dailyPoints, quarterPoints, loadMetadata, run
    };
}));
