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
    const order = ['electrification-scenario.js', 'electrification-panel.js', '"script.js']
        .map((name) => html.indexOf(name));
    assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2]);
});

function panelContext(run) {
    const source = fs.readFileSync(
        path.join(__dirname, '../policy-tool-frontend/electrification-panel.js'), 'utf8'
    );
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
    assert.match(markup, /about 30<\/td><td>0/);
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
