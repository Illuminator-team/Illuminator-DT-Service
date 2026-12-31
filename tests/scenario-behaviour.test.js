'use strict';
// Does the page react to the sliders as a user expects? Checks every figure and chart of the scenario panel, with
// the answers of a running server. Skipped without SCENARIO_URL:
//   SCENARIO_URL=http://127.0.0.1:8080 SCENARIO_POSTCODES=9999XA,9999XH node --test tests/scenario-behaviour.test.js
// SCENARIO_REGION names another region, SCENARIO_WINTER another winter than the load year (mild, cold). Through Traefik the URL ends in /models/congestion.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const scenario = require('../policy-tool-frontend/electrification-scenario.js');

const { SCENARIO_URL: url, SCENARIO_REGION: region = null, SCENARIO_VIEW: view = 'full', SCENARIO_WINTER: winter = null } = process.env;
const postcodes = (process.env.SCENARIO_POSTCODES || '').split(',').filter(Boolean);
const COPS = [1, 3, 6];
const FRACTIONS = [0, 0.3, 0.7, 1];

const context = vm.createContext({
    ElectrificationScenario: scenario, escapeHtml: String, document: { getElementById: () => ({ dataset: {} }) }
});
vm.runInContext(fs.readFileSync(path.join(__dirname, '../policy-tool-frontend/electrification-panel.js'), 'utf8'), context);

// Everything the user sees for one position of the sliders.
function shown(result) {
    context.result = result;
    return JSON.parse(vm.runInContext(`JSON.stringify({
        text: [electrificationHeatMarkup(result), electrificationLimitsMarkup(result),
            ...result.supply_areas.map((area) => electrificationAreaMarkup(area, result.winter?.winter_id))],
        charts: Object.fromEntries(electrificationChartChoices(result).map(({ value, label }) =>
            [label, electrificationChartData(result, value).datasets.map(({ label: name, data }) => ({ name, values: data.map(({ y }) => y) }))]))
    })`, context));
}

const answers = new Map();
async function ask(fraction, cop) {
    const key = `${fraction}/${cop}`;
    if (!answers.has(key)) {
        const response = await fetch(`${url}/scenarios/electrification`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(scenario.buildRequest(postcodes, { fraction, cop, view, region, winter }))
        });
        assert.equal(response.status, 200, await response.clone().text());
        const result = await response.json();
        answers.set(key, { result, page: shown(result) });
    }
    return answers.get(key);
}
const line = ({ page }, chart, name) => page.charts[Object.keys(page.charts).find((label) => label.startsWith(chart))]
    .find((dataset) => dataset.name.startsWith(name)).values;
const total = (values) => values.reduce((a, b) => a + b, 0);
const options = { skip: !url && 'SCENARIO_URL is not set' };

test('at 0% nothing on the page depends on the COP, and before equals after', options, async () => {
    const pages = [];
    for (const cop of COPS) pages.push(await ask(0, cop));
    for (const { page } of pages) assert.deepEqual(page, pages[0].page);
    assert.ok(line(pages[0], 'Heating per day', 'Gas').some((value) => value > 0), 'choose postcodes with gas');
    assert.ok(line(pages[0], 'Heating per day', 'Added heat pumps').every((value) => value === 0));
    for (const area of pages[0].result.supply_areas) {
        assert.equal(area.added_peak_kw, 0);
        if (area.series) assert.deepEqual(area.series.daily.max_after_mw, area.series.daily.max_before_mw);
        for (const item of area.congestion || []) assert.deepEqual(item.after, item.before);
        for (const item of area.winters || []) {
            if (area.series) assert.ok(!context.electrificationHighestLoad(item).text.includes('to'), 'no range at 0%');
        }
    }
});

test('at 100% no gas is left for heating', options, async () => {
    const answer = await ask(1, 3);
    assert.equal(answer.result.heat.gas_use_m3_after, 0);
    assert.ok(line(answer, 'Heating per day', 'Gas').every((value) => value === 0));
});

test('a higher COP gives less electricity and leaves the gas alone', options, async () => {
    for (const fraction of FRACTIONS.slice(1)) {
        for (let i = 1; i < COPS.length; i += 1) {
            const [low, high] = [await ask(fraction, COPS[i - 1]), await ask(fraction, COPS[i])];
            assert.ok(high.result.heat.added_electricity_kwh < low.result.heat.added_electricity_kwh);
            assert.deepEqual(line(high, 'Heating per day', 'Gas'), line(low, 'Heating per day', 'Gas'));
            high.result.supply_areas.forEach((area, j) => {
                assert.ok(area.added_peak_kw <= low.result.supply_areas[j].added_peak_kw, area.supply_area_id);
            });
        }
    }
});

test('a higher share gives more electricity and less gas, and the chart adds up to the figure', options, async () => {
    for (const cop of COPS) {
        for (let i = 0; i < FRACTIONS.length; i += 1) {
            const now = await ask(FRACTIONS[i], cop);
            const added = now.result.heat.added_electricity_kwh / 1000;
            assert.ok(Math.abs(total(line(now, 'Heating per day', 'Added heat pumps')) - added) <= 1e-6 * added + 1e-6);
            if (!i) continue;
            const before = await ask(FRACTIONS[i - 1], cop);
            assert.ok(now.result.heat.added_electricity_kwh > before.result.heat.added_electricity_kwh);
            assert.ok(now.result.heat.gas_use_m3_after < before.result.heat.gas_use_m3_after);
            now.result.supply_areas.forEach((area, j) => {
                assert.ok(area.added_peak_kw >= before.result.supply_areas[j].added_peak_kw, area.supply_area_id);
            });
        }
    }
});

test('every place that names the chosen winter gives the same figures', options, async () => {
    for (const cop of COPS) {
        const { result } = await ask(0.7, cop);
        if (!result.winter) continue;
        if (winter) assert.equal(result.winter.winter_id, winter);
        for (const area of result.supply_areas) {
            const now = area.winters.find((item) => item.winter_id === result.winter.winter_id);
            assert.equal(now.added_peak_kw, area.added_peak_kw);
            if (area.series) assert.equal(now.max_after_mw, Math.max(...area.series.daily.max_after_mw));
            if (area.congestion) assert.deepEqual(now.after, area.congestion.map((item) => item.after));
            const peaks = Object.fromEntries(area.winters.map((item) => [item.winter_id, item.added_peak_kw]));
            if (area.added_peak_kw > 0) assert.ok(peaks.cold > peaks.mild, area.supply_area_id);
            if (!area.congestion) continue;
            // A cold winter must never look easier for a station than a mild one.
            const [mild, cold] = ['mild', 'cold'].map((id) => area.winters.find((item) => item.winter_id === id));
            cold.busiest_days.max_overload_mw.forEach((mw, i) => {
                assert.ok(mw >= mild.after[i].max_overload_mw - 1e-9 && mw >= cold.after[i].max_overload_mw - 1e-9, area.supply_area_id);
            });
            if (area.series) assert.ok(cold.busiest_days.max_after_mw >= Math.max(mild.max_after_mw, cold.max_after_mw));
        }
    }
});
