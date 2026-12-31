const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const scenario = require('../policy-tool-frontend/electrification-scenario.js');

const INPUT = { fraction: 0.5, cop: 3, view: 'added_load' };

function reply(status, payload) {
    return async () => ({ ok: status < 400, status, json: async () => payload });
}

test('postcodes are read from any list, with or without a space', () => {
    assert.deepEqual(scenario.parsePostcodes('1811ab, 1811 AC;1811AD\n1811AB'), {
        postcodes: ['1811AB', '1811AC', '1811AD'], invalid: []
    });
    assert.deepEqual(scenario.parsePostcodes('1811AB 181 0811AC 1811ABC'), {
        postcodes: ['1811AB'], invalid: ['181', '0811AC', '1811ABC']
    });
    assert.deepEqual(scenario.parsePostcodes(''), { postcodes: [], invalid: [] });
});

test('a request holds each selected postcode once, sorted', () => {
    assert.deepEqual(scenario.buildRequest(new Set(['1811AC', '1811 ab', '1811AB']), INPUT), {
        postcodes: ['1811AB', '1811AC'], electrified_fraction: 0.5, cop: 3, view: 'added_load'
    });
});

test('a request outside the limits of the service is not sent', () => {
    const many = Array.from({ length: 1501 }, (_, i) => `${1000 + i}AA`);
    assert.throws(() => scenario.buildRequest([], INPUT), /at least one/);
    assert.throws(() => scenario.buildRequest(many, INPUT), /at most 1500/);
    assert.throws(() => scenario.buildRequest(['1811AB'], { ...INPUT, fraction: 1.1 }), /share/);
    assert.throws(() => scenario.buildRequest(['1811AB'], { ...INPUT, cop: Number('') }), /COP/);
    assert.throws(() => scenario.buildRequest(['1811AB'], { ...INPUT, view: 'x' }), /view/);
});

test('the server decides which views are offered', () => {
    const views = (value) => scenario.allowedViews({ electrification_scenario: value });
    assert.deepEqual(views({ status: 'available', most_detailed_view: 'added_load' }), ['added_load']);
    assert.deepEqual(views({ status: 'available', most_detailed_view: 'full' }), scenario.VIEWS);
    assert.deepEqual(views({ status: 'available', most_detailed_view: 'other' }), []);
    assert.deepEqual(views({ status: 'unavailable', most_detailed_view: 'full' }), []);
    // the congestion image before 0.5.0 has no such key
    assert.deepEqual(views(undefined), []);
});

test('errors become a sentence for the user', async () => {
    const run = (status, payload) => scenario.run(reply(status, payload), {});
    await assert.rejects(run(429, null), /Too many requests/);
    await assert.rejects(run(404, { detail: 'Not Found' }), /not available right now/);
    await assert.rejects(run(503, { error: { code: 'SCENARIO_BUSY' } }), /busy/);
    await assert.rejects(run(503, { error: { code: 'SCENARIO_DATA_UNAVAILABLE' } }), /not available/);
    await assert.rejects(run(403, { error: { code: 'SCENARIO_VIEW_NOT_ALLOWED' } }), /view/);
    await assert.rejects(run(500, null), /failed \(500\)/);
});

test('postcodes that count as zero are named next to the totals', () => {
    const none = { pc6: '2622DB', flags: ['no_gas_connections'] };
    const missing = { pc6: '1486MG', flags: ['no_gas_data'] };
    assert.equal(scenario.noGasSummary([], 3), '');
    assert.equal(scenario.noGasSummary([missing], 1), '');
    assert.match(scenario.noGasSummary([none], 1), /^This postcode has no gas connection/);
    assert.match(scenario.noGasSummary([none, missing], 3), /^1 of the 3 selected postcodes has .* counts as zero/);
    assert.match(scenario.noGasSummary([none, none], 3), /^2 of the 3 selected postcodes have .* count as zero/);
});

test('a run posts JSON to the congestion service', async () => {
    let call;
    const result = await scenario.run(async (url, options) => {
        call = { url, options };
        return { ok: true, status: 200, json: async () => ({ view: 'added_load' }) };
    }, { cop: 3 });
    assert.equal(call.url, '/models/congestion/scenarios/electrification');
    assert.equal(call.options.method, 'POST');
    assert.equal(call.options.body, '{"cop":3}');
    assert.deepEqual(result, { view: 'added_load' });
});

test('days stay 24 hours apart over a clock change', () => {
    const points = scenario.dailyPoints('2023-03-25', [1, 2, 3]);
    assert.deepEqual(points.map(({ x }) => new Date(x).toISOString().slice(0, 10)),
        ['2023-03-25', '2023-03-26', '2023-03-27']);
    assert.throws(() => scenario.dailyPoints('x', [1]), /invalid start date/);
    const quarters = scenario.quarterPoints('2022-12-31T23:00:00Z', [1, 2]);
    assert.equal(quarters[1].x - quarters[0].x, 900000);
});

test('left out postcodes are named by reason, long lists are cut', () => {
    assert.deepEqual(scenario.excludedSummary([
        { pc6: '1811AB', reason: 'no_gas_data' }, { pc6: '1811AC', reason: 'no_gas_data' },
        { pc6: '1811AD', reason: 'no_published_supply_area' }
    ]), ['1811AB, 1811AC (gas use not published)', '1811AD (no known supply area, only in the totals)']);
    const many = Array.from({ length: 15 }, (_, i) => ({ pc6: `18${10 + i}AB`, reason: 'no_address_data' }));
    assert.match(scenario.excludedSummary(many)[0], /1821AB and 3 more \(not in the data\)$/);
});

test('the page has every element the panel uses and loads the files in order', () => {
    const folder = path.join(__dirname, '../policy-tool-frontend');
    const html = fs.readFileSync(path.join(folder, 'index.html'), 'utf8');
    const panel = fs.readFileSync(path.join(folder, 'electrification-panel.js'), 'utf8');
    const ids = [...panel.matchAll(/electrificationElement\('([a-z-]+)'\)/g)].map((m) => m[1]);
    assert.ok(ids.length > 10);
    ids.forEach((id) => assert.ok(html.includes(`id="electrification-${id}"`), id));
    scenario.VIEWS.forEach((view) => assert.ok(html.includes(`data-electrification-view="${view}"`)));
    assert.ok(html.includes('data-electrification-view="impact"'));
    const order = ['electrification-scenario.js', 'electrification-impact.js', 'electrification-panel.js', '"script.js']
        .map((name) => html.indexOf(name));
    assert.ok(order[0] > 0 && order.every((place, i) => !i || order[i - 1] < place));
});

function panelContext(run) {
    const source = ['electrification-impact.js', 'electrification-panel.js']
        .map((name) => fs.readFileSync(path.join(__dirname, '../policy-tool-frontend', name), 'utf8')).join('\n');
    const elements = {};
    const timers = [];
    const context = vm.createContext({
        ElectrificationScenario: { ...scenario, run },
        fetch: null,
        escapeHtml: String,
        setTimeout: (action) => timers.push(action),
        clearTimeout: () => { timers.length = 0; },
        document: {
            getElementById: (id) => (elements[id] ??= { dataset: {}, value: '3' }),
            querySelectorAll: () => []
        }
    });
    vm.runInContext(source, context);
    return { elements, timers, evaluate: (code) => vm.runInContext(code, context) };
}

test('quick clicks give one calculation, for the last selection', () => {
    const { timers, evaluate } = panelContext();
    evaluate("electrificationViews = ['added_load'];");
    evaluate("toggleElectrificationPostcode('1811AB'); toggleElectrificationPostcode('1811 ac');");
    assert.equal(timers.length, 1);
    assert.equal(evaluate("[...electrificationSelection].join()"), '1811AB,1811AC');
    evaluate("toggleElectrificationPostcode('1811AB'); toggleElectrificationPostcode('1811AC');");
    assert.equal(timers.length, 0, 'nothing to calculate without postcodes');
});

test('an answer for an earlier selection is dropped', async () => {
    const answers = [];
    const { evaluate } = panelContext(() => new Promise((resolve) => answers.push(resolve)));
    evaluate("electrificationViews = ['added_load']; electrificationView = 'added_load';");
    evaluate("shown = []; renderElectrificationResult = (result) => shown.push(result);");
    evaluate("toggleElectrificationPostcode('1811AB');");
    const first = evaluate('runElectrificationScenario()');
    evaluate("toggleElectrificationPostcode('1811AC');");
    const second = evaluate('runElectrificationScenario()');
    answers[1]('new');
    answers[0]('old');
    await Promise.all([first, second]);
    assert.equal(evaluate('shown.join()'), 'new');
});

test('the heating chart shows only added heat pumps, and no such line from an older server', () => {
    const { evaluate } = panelContext();
    const chart = (daily) => {
        evaluate(`daily = ${JSON.stringify({ start_date: '2023-01-01', gas_input_kwh: [1000], heat_pump_electricity_kwh: [5000], ...daily })}`);
        return JSON.parse(evaluate("JSON.stringify(electrificationChartData({ daily }, 'heat').datasets.map(({ label, data }) => [label, data[0].y]))"));
    };
    assert.deepEqual(chart({ added_heat_pump_electricity_kwh: [0] }), [['Gas used (energy content, before boiler losses)', 1], ['Added heat pumps (electricity)', 0]]);
    assert.deepEqual(chart({}), [['Gas used (energy content, before boiler losses)', 1]]);
});

test('hours above the capacity are rounded, and a small number is never shown as zero', () => {
    assert.deepEqual([0, 0.25, 7.4, 34.2, 1234].map(scenario.roundedHours),
        ['0', 'less than 1', 'about 7', 'about 30', 'about 1.250']);
});

test('the waiting list comes from the capacity map, and an unknown area gives none', async () => {
    let url;
    const reply = (features) => async (value) => { url = String(value); return { ok: true, status: 200, json: async () => ({ features }) }; };
    const list = await scenario.loadWaitingList(reply([{ properties: {
        queue_withdrawal_mw: 5.2, unique_requests_withdrawal: 15, source_reference_period: '2026',
        existing_transport_capacity_withdrawal_mw: 23, required_transport_capacity_withdrawal_mw: 24,
        year_solved_withdrawal: '2030', tennet_year_solved_withdrawal: '2036'
    } }]), 'OS OTERLEEK 10-2i');
    assert.deepEqual(list, {
        mw: 5.2, requests: 15, year: '2026', present: 23, needed: 24, solved: '2030', solvedTennet: '2036'
    });
    assert.match(decodeURIComponent(url), /withdrawal_service_area_id='OS OTERLEEK 10-2i'/);
    assert.equal(await scenario.loadWaitingList(reply([]), 'Delft 3'), null);
});

test('a selection without gas data gives a message with the postcodes, not tiles with zero', () => {
    const { evaluate } = panelContext();
    evaluate(`empty = ${JSON.stringify({
        postcodes_selected: 1, postcodes_with_gas_data: 0, flagged: [], supply_areas: [],
        excluded: [{ pc6: '1811AC', reason: 'no_address_data' }], heat: { gas_use_m3_before: 0 }
    })}`);
    const markup = evaluate('electrificationHeatMarkup(empty)');
    assert.match(markup, /No result for this selection/);
    assert.match(markup, /1811AC \(not in the data\)/);
    assert.doesNotMatch(markup, /class="tile"/);
});

test('a card never stays silent about a waiting list that is not in the data', () => {
    const { evaluate } = panelContext();
    assert.match(evaluate('electrificationWaitingMarkup(null)'), /not in our data/);
    assert.match(evaluate('electrificationWaitingMarkup({ mw: null })'), /not in our data/);
    assert.match(evaluate('electrificationWaitingMarkup({ mw: 0 })'), /0 MW/);
    assert.match(evaluate("electrificationWaitingMarkup({ mw: 5.2, requests: 15, year: '2026' })"), /5,2 MW, 15 requests/);
    assert.match(evaluate("electrificationWaitingMarkup({ mw: 5.2, requests: 1, year: '2026' })"), /5,2 MW, 1 request \(/);
});

test('a card shows the needed capacity of the grid operator, with a warning when the station is full', () => {
    const { evaluate } = panelContext();
    const markup = (list) => evaluate(`electrificationNeededMarkup(${JSON.stringify(list)})`).replace(/\s+/g, ' ');
    assert.match(markup({ needed: 40, present: 40, year: '2026' }), /warning.*40 MW, with 40 MW present \(2026\).*not a measured load/);
    assert.match(markup({ needed: 17, present: 19, year: '2026' }), /class="electrification-note".*17 MW, with 19 MW present/);
    assert.match(markup(null), /not in our data/);
    [{ needed: null, present: null }, { needed: 5, present: null }].forEach((list) => assert.match(markup(list), /not published/));
});

test('the view buttons are hidden when there is one view', () => {
    const { elements, evaluate } = panelContext();
    for (const [views, hidden] of [[['added_load'], true], [['added_load', 'metrics', 'full'], false], [[], true]]) {
        evaluate(`electrificationViews = ${JSON.stringify(views)}; updateElectrificationControls();`);
        assert.equal(elements['electrification-views'].hidden, hidden);
    }
});

test('the limit badge depends on both power factors', () => {
    const area = (...hours) => ({ congestion: hours.map((value) => ({ after: { hours: value } })) });
    assert.equal(scenario.limitState(area(0, 0)), 'within');
    assert.equal(scenario.limitState(area(0, 5)), 'depends');
    assert.equal(scenario.limitState(area(2, 5)), 'above');
    assert.equal(scenario.limitState({ congestion: null }), null);
});

test('the map script checks for the panel before every use', () => {
    const script = fs.readFileSync(
        path.join(__dirname, '../policy-tool-frontend/script.js'), 'utf8'
    );
    const rest = script
        .replace(/const hasElectrificationPanel = [^;]+;/, '')
        .replace(/if \(hasElectrificationPanel[^{]*\{[^}]*\}/g, '');
    assert.doesNotMatch(rest, /electrification[A-Z]|Electrification[A-Z]/);
});

test('the result explains why its gas use differs from the gas map', () => {
    const { evaluate } = panelContext();
    const note = (used, year) => evaluate(`electrificationWeatherNote({ gas_use_m3_before: ${used}, gas_use_m3_standard_year: 1000 }, ${year})`)
        .replace(/\s+/g, ' ');
    assert.match(note(901, 2023), /weather of 2023: 10% less than the 1\.000 m³ in a year with average weather/);
    assert.match(note(1038, 2012), /weather of 2012: 4% more than the 1\.000 m³/);
    assert.equal(evaluate('electrificationWeatherNote({ gas_use_m3_before: 0, gas_use_m3_standard_year: 0 })'), '');
});

const WINTERS = [{ winter_id: 'mild', weather_year: 2023 }, { winter_id: 'cold', weather_year: 2012 }];

test('the cold winter is the first choice, and an older server gets no winter in the request', () => {
    const metadata = { electrification_scenario: { winters: WINTERS, regions: { delft: { winters: WINTERS.slice(0, 1) } } } };
    assert.deepEqual(scenario.allowedWinters(metadata), [{ id: 'cold', year: 2012 }, { id: 'mild', year: 2023 }]);
    assert.deepEqual(scenario.allowedWinters(metadata, 'delft'), [{ id: 'mild', year: 2023 }]);
    assert.deepEqual(scenario.allowedWinters({ electrification_scenario: {} }), []);
    const input = { fraction: 0.5, cop: 3, view: 'full' };
    assert.equal(scenario.buildRequest(['1811AB'], { ...input, winter: 'cold' }).winter, 'cold');
    assert.ok(!('winter' in scenario.buildRequest(['1811AB'], { ...input, winter: null })));
});

test('the texts name the weather of the chosen winter, and say that the real peak can be higher', () => {
    const { evaluate } = panelContext();
    const show = (name, result) => evaluate(`${name}(${JSON.stringify(result)})`).replace(/\s+/g, ' ');
    const of = (winter, extra = {}) => ({
        winter: { ...winter, cop_year: 2.84, cop_at_peak: 1.52, outdoor_c_at_peak: -14.9 },
        electrified_fraction: 0.5, provenance: { load_year: 2023 }, supply_areas: [], ...extra
    });
    const [mild, cold] = WINTERS.map((winter) => of(winter));
    assert.match(show('electrificationLimitsMarkup', cold), /weather of 2012.*only 1997 and 2012.*can be higher: electric backup heating is not included\./);
    assert.match(show('electrificationLimitsMarkup', of(WINTERS[1], { supply_areas: [{ congestion: [{}] }] })), /not included, and the load before the change keeps the weather of 2023/);
    assert.match(show('electrificationLimitsMarkup', mild), /weather of 2023, a mild year\. In a cold winter the peak is higher/);
    assert.match(show('electrificationEfficiencyMarkup', cold), /weather of 2012: 2,8 on average, and 1,5 .* at -15 °C/);
    assert.match(show('electrificationEfficiencyMarkup', of(WINTERS[1], { electrified_fraction: 0 })), /At 0%.*changes nothing/);
    const labels = (result) => JSON.parse(evaluate(`JSON.stringify(electrificationChartChoices(${JSON.stringify(result)}))`)).map(({ label }) => label);
    assert.deepEqual(labels(cold), ['Heating per day (selected postcodes), weather of 2012']);
    assert.deepEqual(labels(mild), ['Heating per day (selected postcodes)']);
});

test('a station shows both winters side by side, and nothing about them from an older server', () => {
    const { evaluate } = panelContext();
    const area = { winters: [
        { ...WINTERS[0], added_peak_kw: 100, max_after_mw: 10, after: [{ hours: 0 }] },
        { ...WINTERS[1], added_peak_kw: 230, max_after_mw: 12, after: [{ hours: 34 }] }
    ] };
    const markup = evaluate(`electrificationWintersMarkup(${JSON.stringify(area)}, 'cold')`);
    assert.match(markup, /data-chosen="true">Cold winter \(2012\)<\/th><th>Mild winter \(2023\)/);
    assert.match(markup, /230<\/td><td>100/);
    assert.match(markup, /about 30<\/td><td>none in the model/);
    assert.equal(evaluate('electrificationWintersMarkup({})'), '');
});

test('the station status covers a cold spell on the busiest days, also without the load itself', () => {
    const area = (hours, overload) => ({
        congestion: hours.map((value) => ({ after: { hours: value } })),
        winters: [{ winter_id: 'mild' }, { winter_id: 'cold', busiest_days: { max_overload_mw: overload } }]
    });
    assert.equal(scenario.limitState(area([0, 0], [0.1, 0.5]), 'cold'), 'can');
    assert.equal(scenario.limitState(area([0, 5], [0.1, 0.5]), 'cold'), 'can');
    assert.equal(scenario.limitState(area([3, 5], [0.1, 0.5]), 'cold'), 'above');
    assert.equal(scenario.limitState(area([0, 0], [0, 0.5]), 'cold'), 'depends');
    assert.equal(scenario.limitState(area([0, 0], [0, 0]), 'cold'), 'within');
    assert.equal(scenario.limitState(area([0, 0], [0.1, 0.5]), 'mild'), 'within');
    // Already above in the mild winter: then it is not only a matter of a cold winter.
    const withMild = (...hours) => {
        const item = area([0, 0], [0.1, 0.5]);
        item.winters[0].after = hours.map((value) => ({ hours: value }));
        return item;
    };
    assert.equal(scenario.limitState(withMild(0.5, 8), 'cold'), 'above');
    assert.equal(scenario.limitState(withMild(0, 8), 'cold'), 'can');
});

test('a range is shown only when the date of the cold spell changes the rounded load', () => {
    const { evaluate } = panelContext();
    const text = (low, high) => evaluate(`electrificationHighestLoad(${JSON.stringify({ max_after_mw: low, busiest_days: high && { max_after_mw: high } })}).text`);
    assert.equal(text(31.94, 33.41), '31,9 to 33,4');
    assert.equal(text(31.94, 31.93), '31,9');
    assert.equal(text(31.94, null), '31,9');
});

test('the note under the table explains the hours and names the winter of the status', () => {
    const { evaluate } = panelContext();
    const area = (load) => ({ winters: [
        { ...WINTERS[0], added_peak_kw: 100, max_after_mw: load ? 10 : null, after: [{ hours: 0.5 }] },
        { ...WINTERS[1], added_peak_kw: 230, max_after_mw: load ? 9 : null, after: [{ hours: 0 }],
            busiest_days: { max_overload_mw: [1], max_after_mw: load ? 12 : null } }
    ] });
    for (const load of [true, false]) {
        for (const chosen of ['cold', 'mild']) {
            const note = evaluate(`electrificationWintersMarkup(${JSON.stringify(area(load))}, '${chosen}')`).replace(/\s+/g, ' ');
            assert.match(note, /The hours for 2012 count only with the cold spell in early February.*can be higher/);
            assert.equal(/A range runs from/.test(note), load);
            assert.equal(/status above also covers a cold spell/.test(note), chosen === 'cold');
            assert.equal(/status above is for the mild winter/.test(note), chosen === 'mild');
        }
    }
});

test('only the station with an outdated supply area has its own note, and one note says why no loads are shown', () => {
    const { REGIONS } = require('../policy-tool-frontend/regions.js');
    const { evaluate } = panelContext();
    evaluate(`electrificationRegion.stationNotes = ${JSON.stringify(REGIONS.alkmaar.stationNotes)};
        electrificationCongestionMarkup = electrificationPeakMarkup = electrificationWintersMarkup = electrificationBadge = () => '';`);
    const markup = (id, status = 'no_station_series') => evaluate(`electrificationAreaMarkup(${JSON.stringify({
        supply_area_id: id, added_peak_pct_of_limit: null, added_peak_kw: 0, added_electricity_kwh: 0,
        postcodes_included: 1, postcodes_in_area: 1, limit: null, station_status: status, series: null, congestion: null
    })})`).replace(/\s+/g, ' ');
    assert.match(markup('OS OUDORP 10-1i'), /OS HEILOO 10-1i/);
    assert.doesNotMatch(markup('OS OUDORP 10-2i'), /HEILOO|undefined/);
    // Without a note for the region, a card says it itself; with one, no card repeats it.
    assert.match(markup('OS WARMENHUIZEN 10-1i'), /Heat results only/);
    evaluate(`electrificationRegion.loadNote = ${JSON.stringify(REGIONS.alkmaar.loadNote)};`);
    assert.doesNotMatch(markup('OS WARMENHUIZEN 10-1i'), /Heat results only/);
    const limits = (area) => evaluate(`electrificationLimitsMarkup(${JSON.stringify({
        provenance: { load_year: 2023 }, supply_areas: [area] })})`).replace(/\s+/g, ' ');
    assert.match(limits({ series: null, congestion: null }), /Station loads are not shown, because.*7 to 21% too low, and at the Boekelermeer business park it is much too high/);
    assert.doesNotMatch(limits({ series: null, congestion: [{}] }), /not shown/);
});

test('the wind note names only the stations whose load is shown', () => {
    const { REGIONS } = require('../policy-tool-frontend/regions.js');
    const { evaluate } = panelContext();
    evaluate(`electrificationRegion.windNote = ${JSON.stringify(REGIONS.alkmaar.windNote)};`);
    const note = (...areas) => evaluate(`electrificationWindNote(${JSON.stringify({ supply_areas: areas
        .map(([id, series]) => ({ supply_area_id: id, series, congestion: null })) })})`);
    assert.match(note(['OS OTERLEEK 10-2i', {}], ['OS ALKMAAR 10-1i', {}]), /^ OS OTERLEEK 10-2i: the hours above capacity can be somewhat too low/);
    assert.equal(note(['OS OTERLEEK 10-2i', null]), '');
    // Its turbines have ordinary rotors: the wind part is not too high there.
    assert.equal(note(['OS OTERLEEK 10-4i', {}]), '');
    assert.equal(note(['OS OUDORP 10-1i', {}], ['OS ALKMAAR 10-1i', {}]), '');
});

// --- view D: the policy next to the figures of the grid operator ---

const impactArea = (id, cold, extra = {}) => ({
    supply_area_id: id, postcodes_included: 2, postcodes_in_area: 9,
    winters: [{ winter_id: 'mild', weather_year: 2023, added_peak_kw: cold / 2 }, { winter_id: 'cold', weather_year: 2012, added_peak_kw: cold }],
    ...extra
});
const impactResult = (areas, extra = {}) => ({
    electrified_fraction: 0.3, cop: 3, postcodes_selected: 4, postcodes_with_gas_data: 4, excluded: [], flagged: [], supply_areas: areas, groups: null,
    winter: { winter_id: 'cold', weather_year: 2012, cop_year: 2.8, cop_at_peak: 1.5, outdoor_c_at_peak: -15 },
    provenance: { load_year: 2023, synthetic: false }, ...extra
});
const FULL = { present: 40, needed: 40, mw: 5.7, requests: 27, year: '2026', solved: '2035', solvedTennet: '2036' };
function impactPage(result, lists, { groups = [], unknown = [], earlier = null } = {}) {
    const { evaluate } = panelContext();
    const page = evaluate(`electrificationWinters = [{ id: 'cold', year: 2012 }, { id: 'mild', year: 2023 }];
        impactMarkup(${JSON.stringify(result)}, new Map(${JSON.stringify(lists)}.map(([id, list]) => [id, list === 'failed' ? undefined : list])),
        ${JSON.stringify({ groups, unknown })}, ${JSON.stringify(earlier)})`);
    return Object.fromEntries(Object.entries(page).map(([key, html]) => [key, html.replace(/\s+/g, ' ')]));
}

test('view D uses one unit, and says so when an added peak is very small', () => {
    const { evaluate } = panelContext();
    assert.deepEqual([0, 5, 99.9, 100, 830, 999.4, 999.6, 1900, 34145].map((kw) => evaluate(`impactMegawatts(${kw})`)),
        ['0 MW', 'less than 0,1 MW', 'less than 0,1 MW', '0,10 MW', '0,83 MW', '1,00 MW', '1,0 MW', '1,9 MW', '34,1 MW']);
});

test('the status of view D follows only from the grid operator, and never says that there is room', () => {
    const { evaluate } = panelContext();
    const status = (list) => evaluate(`impactStatus(${list === undefined ? 'undefined' : JSON.stringify(list)})[2]`);
    assert.match(status(FULL), /No capacity left in the grid operator's figures/);
    assert.match(status({ ...FULL, needed: 17, present: 19 }), /waiting list/);
    assert.match(status({ ...FULL, needed: null, present: null }), /waiting list/);
    assert.match(status(null), /No figures of the grid operator in our data/);
    assert.match(status(undefined), /could not be loaded/);
    const page = impactPage(impactResult([impactArea('A', 1900)]), [['A', { ...FULL, needed: 17, present: 19 }]]);
    assert.match(page.stations, /does not mean that there is room/);
});

test('missing figures of the grid operator get a text and no bar', () => {
    const page = (list) => impactPage(impactResult([impactArea('A', 1900)]), [['A', list]]).stations;
    const unpublished = page({ ...FULL, present: null, needed: null });
    assert.equal(unpublished.match(/<em>Not published<\/em>/g).length, 2);
    assert.doesNotMatch(unpublished, /data-kind="(present|needed)"/);
    assert.match(unpublished, /data-kind="queue"/);
    assert.equal(page(null).match(/Not in our data/g).length, 3);
    assert.match(page(null), /There can be one/);
    assert.equal(page('failed').match(/<em>Could not be loaded/g).length, 3);
    [unpublished, page(null), page('failed')].forEach((html) => assert.doesNotMatch(html, /undefined|null|NaN/));
});

test('view D shows no station load, no hours and no sum, also when the server sends them', () => {
    const area = impactArea('A', 4600, { series: { daily: {} }, congestion: [{ after: { hours: 5 } }] });
    const page = impactPage(impactResult([area]), [['A', FULL]]);
    assert.doesNotMatch(page.stations, /hours|modelled load|above capacity/i);
    assert.match(page.summary, /do not add them up/);
    assert.match(page.summary, /expected growth, such as heat pumps, so part of your policy can already be in it/);
    assert.match(page.summary, /backup heating is not included. Added load is before grid losses/);
    assert.match(page.summary, /COP 3,0 in 2023; in the weather of 2012 2,8 on average and 1,5 at the peak \(-15 °C\)/);
    assert.match(page.stations, /2 of 9 postcodes in this region selected/);
});

test('all bars of view D share one scale, so equal lengths mean equal power', () => {
    const { stations } = impactPage(impactResult([impactArea('A', 4000), impactArea('B', 20000)]), [['A', FULL], ['B', null]]);
    assert.match(stations, /a full bar is 40 MW/);
    assert.ok(stations.indexOf('<h4>B') < stations.indexOf('<h4>A'), 'the largest added peak first');
    const widths = [...stations.matchAll(/data-kind="policy" style="width:([\d.]+)%/g)].map((m) => Number(m[1]));
    assert.deepEqual(widths, [50, 10]);
});

test('the difference between two policies agrees with the figures on the page', () => {
    const now = impactResult([impactArea('A', 9264)], { electrified_fraction: 0.6 });
    const earlier = impactResult([impactArea('A', 4632)]);
    const { stations, summary } = impactPage(now, [['A', FULL]], { earlier });
    assert.match(stations, /4,6 MW.*9,3 MW.*Policy 2 adds 4,7 MW more in the cold winter \(2012\)/);
    assert.match(summary, /Policy 1:<\/b> 30% heat pumps.*Policy 2:<\/b> 60% heat pumps/);
    assert.match(impactPage(earlier, [['A', FULL]], { earlier: now }).stations, /4,7 MW less/);
    const same = impactPage(earlier, [['A', FULL]], { earlier });
    assert.match(same.stations, /No difference/);
    assert.match(same.summary, /Move the sliders/);
});

test('the neighbourhoods are ranked, and their postcodes are the selection', () => {
    const { evaluate } = panelContext();
    const parts = JSON.parse(evaluate(`JSON.stringify(impactGroups([{ id: 'BU1', name: 'One', postcodes: ['1811AA', '1811AB'] },
        { id: 'BU2', name: 'Two', postcodes: ['1811AC'] }, { id: 'BU3', name: 'Three', postcodes: ['1811AD'] }],
        ['1811AA', '1811AC', '1899ZZ']))`));
    assert.deepEqual(parts, { groups: [{ id: 'BU1', name: 'One', postcodes: ['1811AA'] }, { id: 'BU2', name: 'Two', postcodes: ['1811AC'] }], unknown: ['1899ZZ'] });
    assert.deepEqual(scenario.buildRequest(['1811AA', '1811AC'], { ...INPUT, groups: parts.groups }).groups,
        [{ group_id: 'BU1', postcodes: ['1811AA'] }, { group_id: 'BU2', postcodes: ['1811AC'] }]);
    const group = (id, cold) => ({ group_id: id, postcodes_with_gas_data: 1, supply_area_ids: ['A'], winters: impactArea('A', cold).winters });
    const { stations } = impactPage(impactResult([impactArea('A', 3000)], { groups: [group('BU1', 1000), group('BU2', 2000)] }), [['A', FULL]], parts);
    assert.ok(stations.indexOf('Two') < stations.indexOf('One'));
    assert.match(stations, /do not have to add up to the station.*Not in the list of CBS: 1899ZZ/);
    assert.doesNotMatch(stations, /without a known station/);
    const loose = impactPage(impactResult([impactArea('A', 3000)], { groups: [group('BU1', 1000), group('BU2', 2000)],
        excluded: [{ pc6: '1811AC', reason: 'no_published_supply_area' }] }), [['A', FULL]], parts);
    assert.match(loose.stations, /Postcodes without a known station count here, but not for a station\./);
    // The first eight are shown; one more is not "1 more neighbourhoods".
    for (const [count, text] of [[9, /<summary>1 more neighbourhood<\/summary>/], [10, /<summary>2 more neighbourhoods<\/summary>/]]) {
        const many = Array.from({ length: count }, (_, i) => ({ id: `B${i}`, name: `N${i}`, postcodes: ['1811AA'] }));
        const page = impactPage(impactResult([impactArea('A', 3000)], { groups: many.map(({ id }, i) => group(id, 1000 + i)) }), [['A', FULL]],
            { groups: many, unknown: [] });
        assert.match(page.stations, text);
    }
});

test('views with a station load start with a warning, and a load below the capacity gets no reassuring badge', () => {
    const { REGIONS } = require('../policy-tool-frontend/regions.js');
    const { evaluate } = panelContext();
    evaluate(`electrificationRegion.loadWarning = ${JSON.stringify(REGIONS.alkmaar.loadWarning)}; electrificationRegion.loadNote = 'x';`);
    assert.match(evaluate("electrificationLoadWarning({ view: 'full' })"), /Do not use the modelled station loads and hours for decisions/);
    assert.equal(evaluate("electrificationLoadWarning({ view: 'added_load' })"), '');
    const area = (hours) => JSON.stringify({ congestion: [{ after: { hours } }] });
    assert.match(evaluate(`electrificationBadge(${area(0)}, null)`), /data-tone="neutral".*No conclusion from our model/);
    assert.match(evaluate(`electrificationBadge(${area(3)}, null)`), /above capacity/);
    // A station without a load in the package says so in these views.
    assert.equal(evaluate("showsElectrificationLoadNote([{}], 'full')"), false);
    assert.equal(evaluate("showsElectrificationLoadNote([{}], 'added_load')"), true);
});

test('a neighbourhood without data is no zero, and partly known or without gas use says so', () => {
    const names = ['Known', 'Partly', 'Unknown', 'No gas'];
    const groups = names.map((name, i) => ({ id: `BU${i}`, name, postcodes: Array.from({ length: 30 }, (_, n) => `18${i}${n}`) }));
    const answer = (known, cold) => (_, i) => ({
        group_id: `BU${i}`, postcodes_with_gas_data: known[i], supply_area_ids: known[i] ? ['A'] : [], winters: impactArea('A', cold[i]).winters
    });
    const { stations } = impactPage(impactResult([impactArea('A', 3000)], {
        groups: names.map(answer([30, 12, 0, 30], [1000, 2000, 0, 0]))
    }), [['A', FULL]], { groups });
    const list = stations.slice(stations.indexOf('Which neighbourhoods'));
    const places = ['Partly', 'Known', 'No gas', 'Unknown'].map((name) => list.indexOf(`<span>${name}<`));
    assert.ok(places.every((place, i) => place > 0 && (!i || places[i - 1] < place)), 'no data below the ranked ones');
    assert.match(list, /Partly<small>A<\/small><small>12 of 30 postcodes with data<\/small><\/span>.*?<strong>2,0 MW/);
    assert.match(list, /Unknown<\/span><em>No gas data<\/em>/);
    assert.match(list, /No gas<small>A<\/small><small>no gas use in the data<\/small><\/span><div class="impact-track"><\/div><strong>0 MW/);
    assert.doesNotMatch(list, /Known<small>A<\/small><small>/);
});

test('a large missing part of the selection is named above the figures in every view', () => {
    const { evaluate } = panelContext();
    const missing = (selected, known) => evaluate(`electrificationMissingMarkup({ postcodes_selected: ${selected}, postcodes_with_gas_data: ${known} })`).replace(/\s+/g, ' ');
    assert.match(missing(266, 96), /170 of 266 selected postcodes have no data; the added load is too low/);
    assert.equal(missing(517, 513), '');
    assert.equal(missing(1, 1), '');
    const { summary } = impactPage(impactResult([impactArea('A', 3000)], { postcodes_selected: 266, postcodes_with_gas_data: 96 }), [['A', FULL]]);
    assert.ok(summary.indexOf('170 of 266') > 0 && summary.indexOf('170 of 266') < summary.indexOf('Your policy'));
});

test('no hours above the capacity never reads as room on the station', () => {
    const { evaluate } = panelContext();
    const show = (before, after) => {
        const figures = (hours) => ({ hours, energy_mwh: hours, max_overload_mw: hours, max_overload_pct_of_limit: hours });
        const item = { limit_mw: 40, power_factor: 1, before: figures(before), after: figures(after) };
        return evaluate(`electrificationCongestionMarkup(${JSON.stringify({ congestion: [item, item], winters: [] })}, 'mild')`)
            .replace(/\s+/g, ' ');
    };
    assert.match(show(0, 0), /<strong>none in the model<\/strong>/);
    assert.match(show(0, 0), /does not mean that there is room: the modelled load can be too low/);
    assert.match(show(0, 12), /<strong>none in the model → about 12<\/strong>/);
    assert.doesNotMatch(show(0, 12), /there is room/);
    assert.match(show(30, 60), /<strong>about 30 → about 60<\/strong>.*above its capacity in the model before any change/);
    assert.doesNotMatch(show(0, 0), /Hours above capacity<\/th><td>0</);
});

test('the page opens with the added load, also when the server releases the station loads', () => {
    assert.equal(panelContext().evaluate('electrificationView'), 'added_load');
});

test('the status of the grid operator stands above our own load, and our load below the capacity is no conclusion', () => {
    const { evaluate } = panelContext();
    const figures = (hours) => ({ hours, energy_mwh: 0, max_overload_mw: 0, max_overload_pct_of_limit: 0 });
    const area = {
        supply_area_id: 'A', postcodes_included: 1, postcodes_in_area: 2, added_peak_kw: 5, added_electricity_kwh: 5,
        added_peak_pct_of_limit: 1, limit: { value: 40, year: 2026 }, station_status: 'available',
        congestion: [{ limit_mw: 40, power_factor: 1, before: figures(0), after: figures(0) }]
    };
    const markup = evaluate(`electrificationAreaMarkup(${JSON.stringify(area)}, null, 'metrics')`);
    assert.ok(markup.indexOf('data-waiting-list') < markup.indexOf('Our modelled load'));
    assert.match(markup, /No conclusion from our model/);
    assert.match(evaluate('electrificationOperatorBadge({ present: 40, needed: 40, mw: 5 })'), /No capacity left in the grid operator/);
});

test('the reason for hidden loads is gone once the server releases them, and Oudorp keeps its own', () => {
    const { REGIONS } = require('../policy-tool-frontend/regions.js');
    const { evaluate } = panelContext();
    evaluate(`electrificationRegion.loadNote = 'Station loads are not shown';
        electrificationRegion.stationNotes = ${JSON.stringify(REGIONS.alkmaar.stationNotes)};`);
    evaluate("electrificationViews = ['added_load', 'impact']");
    assert.equal(evaluate("showsElectrificationLoadNote([{}], 'added_load')"), true);
    evaluate("electrificationViews = ['added_load', 'metrics', 'full', 'impact']");
    assert.equal(evaluate("showsElectrificationLoadNote([{}], 'added_load')"), false);
    const oudorp = { supply_area_id: 'OS OUDORP 10-2i', station_status: 'no_station_series', limit: null, added_peak_pct_of_limit: null };
    assert.match(evaluate(`electrificationAreaMarkup(${JSON.stringify(oudorp)}, null, 'full')`), /far too much electricity use at the Boekelermeer/);
});

test('a load around the capacity is never called below it', () => {
    const { evaluate } = panelContext();
    const figures = (hours) => ({ hours, energy_mwh: hours, max_overload_mw: hours, max_overload_pct_of_limit: hours });
    // Hours at power factor 1 and 0.95, and the overload on the busiest days at both.
    const show = (hours, overload = null) => {
        const winters = [
            { ...WINTERS[0], added_peak_kw: 1, after: [figures(0), figures(0)] },
            { ...WINTERS[1], added_peak_kw: 2, after: hours.map(figures), busiest_days: overload && { max_overload_mw: overload } }
        ];
        const area = { winters, congestion: hours.map((value, i) => ({
            limit_mw: 23, power_factor: [1, 0.95][i], before: figures(0), after: figures(value)
        })) };
        const json = JSON.stringify(area);
        return ['Congestion', 'Winters'].map((part) => evaluate(`electrification${part}Markup(${json}, 'cold')`).replace(/\s+/g, ' '));
    };
    const [busy, busyWinters] = show([0, 6], [0.3, 1.4]);
    assert.match(busy, /<strong>only on the busiest days<\/strong>/);
    assert.match(busy, /None with the cold spell in early February\. With a cold spell on the busiest days of this station the model does go above/);
    assert.doesNotMatch(busy, /does not reach the capacity/);
    assert.match(busyWinters, /Hours above capacity<\/th><td>only on the busiest days<\/td><td>none in the model/);
    const [near, nearWinters] = show([0, 6]);
    assert.match(near, /<strong>around the capacity<\/strong>.*comes close to the capacity: at power factor 1 it stays just below/);
    assert.doesNotMatch(near, /does not reach the capacity/);
    assert.match(nearWinters, /Hours above capacity<\/th><td>around the capacity/);
    assert.match(show([0, 0], [0, 0.2])[0], /<strong>around the capacity/);
    assert.match(show([0, 0], [0, 0])[0], /<strong>none in the model.*does not reach the capacity/);
    assert.match(show([5, 9], [0.3, 1.4])[0], /none in the model → about 5<\/strong>/);
    // Also for the load before the change.
    const item = (factor, before, after) => ({ limit_mw: 23, power_factor: factor, before: figures(before), after: figures(after) });
    assert.match(evaluate(`electrificationCongestionMarkup(${JSON.stringify({ congestion: [item(1, 0, 30), item(0.95, 4, 60)] })}, null)`),
        /around the capacity → about 30/);
});

test('the notes on the gas figures belong to one data package', () => {
    const file = path.join(__dirname, '../policy-tool-frontend/electrification-panel.js');
    const source = fs.readFileSync(file, 'utf8');
    const cut = (name) => source.slice(source.indexOf(`function ${name}`), source.indexOf('\n}\n', source.indexOf(`function ${name}`)) + 3);
    const context = { electrificationRegion: { energyPackage: 'a-2', note: 'Known.' }, electrificationNumber: String };
    vm.runInNewContext(cut('electrificationSourceNote') + cut('electrificationSharedNote'), context);
    const result = (version) => ({ provenance: { package_version: version } });
    assert.equal(context.electrificationSourceNote(result('a-2')), 'Known.');
    assert.equal(context.electrificationSourceNote(result('a-1')), 'Gas use: data package a-1.');
    const rows = { package_version: 'a-2', postcodes: { '1811AA': { gas: ['1811AA', '1811AB', 30] }, '1811AC': { gas: ['1811AC', '1811AC', 12] } } };
    const note = context.electrificationSharedNote(result('a-2'), new Set(['1811AA', '1811AC', '1811AD']), rows);
    assert.match(note, /shared with neighbouring postcodes for 1/);
    assert.match(note, /fewer than 20 connections for 1/);
    assert.equal(context.electrificationSharedNote(result('a-1'), new Set(['1811AA']), rows), '');
    assert.equal(context.electrificationSharedNote(result('a-2'), new Set(['1811AD']), rows), '');
});
