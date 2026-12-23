// The heating electrification panel. Loaded before script.js, which calls
// `initializeElectrificationPanel` and asks `electrificationSelection` about the map.
const electrificationSelection = new Set();
let electrificationChanged = () => {};
let electrificationChart = null;
let electrificationResult = null;
let electrificationViews = [];
let electrificationView = 'added_load';
let electrificationRunning = false;

const electrificationElement = (id) => document.getElementById(`electrification-${id}`);
const electrificationNumber = (value, digits = 0) => Number(value).toLocaleString('nl-NL', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
});

function electrificationPicking() {
    return electrificationElement('pick').checked;
}

function setElectrificationStatus(message = '', state = '') {
    const status = electrificationElement('status');
    status.textContent = message;
    status.dataset.state = state;
}

function updateElectrificationControls() {
    const count = electrificationSelection.size;
    electrificationElement('count').textContent = count === 1 ? '1 postcode' : `${count} postcodes`;
    electrificationElement('target').dataset.state = count ? 'selected' : 'empty';
    const names = [...electrificationSelection].sort();
    electrificationElement('list').textContent = names.length > 24
        ? `${names.slice(0, 24).join(', ')} and ${names.length - 24} more`
        : names.join(', ');
    electrificationElement('clear').disabled = !count;
    electrificationElement('run').disabled = !count || !electrificationViews.length
        || electrificationRunning;
    document.querySelectorAll('[data-electrification-view]').forEach((button) => {
        const view = button.dataset.electrificationView;
        button.disabled = !electrificationViews.includes(view);
        button.title = button.disabled ? 'Not available on this server' : '';
        button.setAttribute('aria-pressed', String(view === electrificationView));
    });
}

// A changed input makes the shown result outdated, so it is removed.
function resetElectrificationResult() {
    electrificationResult = null;
    if (electrificationChart) electrificationChart.destroy();
    electrificationChart = null;
    electrificationElement('output').hidden = true;
    setElectrificationStatus();
    updateElectrificationControls();
}

function toggleElectrificationPostcode(value) {
    // The other inputs are disabled during a run; the map is not.
    if (electrificationRunning) return;
    const postcode = ElectrificationScenario.normalizePostcode(value);
    if (!electrificationSelection.delete(postcode)) electrificationSelection.add(postcode);
    resetElectrificationResult();
    electrificationChanged();
}

function addElectrificationPostcodes() {
    const input = electrificationElement('input');
    const { postcodes, invalid } = ElectrificationScenario.parsePostcodes(input.value);
    postcodes.forEach((postcode) => electrificationSelection.add(postcode));
    resetElectrificationResult();
    electrificationChanged();
    input.value = invalid.join(' ');
    if (invalid.length) {
        setElectrificationStatus(`Not a postcode: ${invalid.slice(0, 8).join(', ')}`, 'error');
    }
}

function electrificationRow(label, ...values) {
    const cells = values.map((value) => `<td>${escapeHtml(value)}</td>`).join('');
    return `<tr><th scope="row">${escapeHtml(label)}</th>${cells}</tr>`;
}

function electrificationHeatMarkup(result) {
    const heat = result.heat;
    const excluded = ElectrificationScenario.excludedSummary(result.excluded);
    return `
        <table class="electrification-table">
            <thead><tr><th>Per year</th><th>Before</th><th>After</th></tr></thead>
            <tbody>
                ${electrificationRow('Gas (m³)', electrificationNumber(heat.gas_use_m3_before), electrificationNumber(heat.gas_use_m3_after))}
                ${electrificationRow('Heat from gas (MWh)', electrificationNumber(heat.gas_heat_kwh_before / 1000), electrificationNumber(heat.gas_heat_kwh_after / 1000))}
                ${electrificationRow('Added electricity (MWh)', '', electrificationNumber(heat.added_electricity_kwh / 1000))}
            </tbody>
        </table>
        <p class="electrification-note">${electrificationNumber(result.postcodes_with_gas_data)} of
            ${electrificationNumber(result.postcodes_selected)} postcodes in the totals.
            ${excluded.length ? `Limited data: ${escapeHtml(excluded.join('; '))}.` : ''}</p>`;
}

function electrificationCongestionMarkup(area) {
    if (!area.congestion) return '';
    return area.congestion.map((item) => `
        <table class="electrification-table">
            <thead><tr><th>Limit ${electrificationNumber(item.limit_mw, 2)} MW (power factor ${electrificationNumber(item.power_factor, 2)})</th><th>Before</th><th>After</th></tr></thead>
            <tbody>
                ${electrificationRow('Hours above limit', electrificationNumber(item.before.hours, 1), electrificationNumber(item.after.hours, 1))}
                ${electrificationRow('Energy above limit (MWh)', electrificationNumber(item.before.energy_mwh, 1), electrificationNumber(item.after.energy_mwh, 1))}
                ${electrificationRow('Highest overload (MW)', electrificationNumber(item.before.max_overload_mw, 2), electrificationNumber(item.after.max_overload_mw, 2))}
                ${electrificationRow('Highest overload (% of limit)', electrificationNumber(item.before.max_overload_pct_of_limit, 1), electrificationNumber(item.after.max_overload_pct_of_limit, 1))}
            </tbody>
        </table>`).join('');
}

function electrificationAreaMarkup(area) {
    const limit = area.limit
        ? `${electrificationNumber(area.limit.value, 1)} MW at power factor 1 (${area.limit.year})`
        : 'not published';
    const share = area.added_peak_pct_of_limit === null
        ? '' : ` (${electrificationNumber(area.added_peak_pct_of_limit, 2)}% of the limit)`;
    const missing = area.station_status === 'no_station_series'
        ? '<p class="electrification-note">Heat results only: there is no modelled station load for this supply area.</p>' : '';
    return `
        <section class="electrification-area">
            <h4>${escapeHtml(area.supply_area_id)}</h4>
            <table class="electrification-table"><tbody>
                ${electrificationRow('Postcodes', `${electrificationNumber(area.postcodes_included)} of ${electrificationNumber(area.postcodes_in_area)}`)}
                ${electrificationRow('Published limit', limit)}
                ${electrificationRow('Added electricity', `${electrificationNumber(area.added_electricity_kwh / 1000)} MWh`)}
                ${electrificationRow('Added peak', `${electrificationNumber(area.added_peak_kw)} kW${share}`)}
            </tbody></table>
            ${missing}${electrificationCongestionMarkup(area)}
        </section>`;
}

function electrificationChartChoices(result) {
    const choices = [{ value: 'heat', label: 'Heating per day (selected postcodes)' }];
    result.supply_areas.forEach((area, index) => {
        if (!area.series) return;
        choices.push({ value: `daily:${index}`, label: `${area.supply_area_id}: highest modelled load per day` });
        choices.push({ value: `week:${index}`, label: `${area.supply_area_id}: modelled load, peak week` });
    });
    return choices;
}

function electrificationChartData(result, choice) {
    const line = (label, data, color, extra = {}) => ({
        label, data, borderColor: color, borderWidth: 1.5, pointRadius: 0, ...extra
    });
    if (choice === 'heat') {
        const { start_date: start, gas_input_kwh: gas, heat_pump_electricity_kwh: pump } = result.daily;
        const mwh = (values) => values.map((value) => value / 1000);
        return {
            unit: 'MWh per day',
            timeUnit: 'month',
            datasets: [
                line('Gas', ElectrificationScenario.dailyPoints(start, mwh(gas)), '#d97706'),
                line('Heat pumps, including existing non-gas heating', ElectrificationScenario.dailyPoints(start, mwh(pump)), '#2980b9')
            ]
        };
    }
    const [kind, index] = choice.split(':');
    const area = result.supply_areas[Number(index)];
    const { daily, peak_week: week } = area.series;
    const [before, after] = kind === 'daily'
        ? [daily.max_before_mw, daily.max_after_mw]
            .map((values) => ElectrificationScenario.dailyPoints(daily.start_date, values))
        : [week.before_mw, week.after_mw]
            .map((values) => ElectrificationScenario.quarterPoints(week.start, values));
    const datasets = [line('Before (modelled)', before, '#2980b9'), line('After (modelled)', after, '#c0392b')];
    if (area.limit) {
        const ends = [before[0].x, before[before.length - 1].x];
        datasets.push(line(
            'Limit at power factor 1', ends.map((x) => ({ x, y: area.limit.value })), '#1e272e', { borderDash: [5, 4] }
        ));
    }
    return { unit: 'MW', timeUnit: kind === 'daily' ? 'month' : 'day', datasets };
}

function renderElectrificationChart() {
    if (!electrificationResult) return;
    const choice = electrificationElement('chart-select').value;
    const { unit, timeUnit, datasets } = electrificationChartData(electrificationResult, choice);
    if (electrificationChart) electrificationChart.destroy();
    electrificationChart = new Chart(electrificationElement('canvas').getContext('2d'), {
        type: 'line',
        data: { datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            parsing: false,
            interaction: { mode: 'nearest', axis: 'x', intersect: false },
            scales: {
                x: {
                    type: 'time',
                    time: { unit: timeUnit, tooltipFormat: timeUnit === 'month' ? 'd MMM' : 'd MMM HH:mm' },
                    ticks: { font: { size: 8 }, maxRotation: 0 }
                },
                y: {
                    title: { display: true, text: unit, font: { size: 9 } },
                    ticks: { font: { size: 8 } }
                }
            },
            plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 9 } } } }
        }
    });
}

function renderElectrificationResult(result) {
    electrificationResult = result;
    const synthetic = result.provenance.synthetic ? 'INVENTED TEST DATA. ' : '';
    const station = result.view === 'added_load' ? ''
        : ' Station load is modelled by the Illuminator project from its consumption, solar and wind models,'
            + ' not measured, and includes grid losses. An area can be above its limit before any change.';
    const limitSources = [...new Set(result.supply_areas.filter((area) => area.limit)
        .map((area) => area.limit.source))];
    const limits = limitSources.length ? ` Limits: ${escapeHtml(limitSources.join(', '))}.` : '';
    electrificationElement('results').innerHTML = `
        ${electrificationHeatMarkup(result)}
        ${result.supply_areas.map((area) => electrificationAreaMarkup(area)).join('')}
        <p class="electrification-note">${synthetic}Model year ${escapeHtml(result.provenance.load_year)}.
            Added load is before grid losses.${station}${limits}</p>`;
    electrificationElement('chart-select').innerHTML = electrificationChartChoices(result)
        .map(({ value, label }) => `<option value="${value}">${escapeHtml(label)}</option>`).join('');
    const firstSeries = result.supply_areas.findIndex((area) => area.series);
    if (firstSeries >= 0) electrificationElement('chart-select').value = `daily:${firstSeries}`;
    electrificationElement('output').hidden = false;
    renderElectrificationChart();
}

async function runElectrificationScenario() {
    if (electrificationRunning) return;
    let body;
    try {
        body = ElectrificationScenario.buildRequest(electrificationSelection, {
            fraction: Number(electrificationElement('fraction').value) / 100,
            cop: Number(electrificationElement('cop').value),
            view: electrificationView
        });
    } catch (error) {
        setElectrificationStatus(error.message, 'error');
        return;
    }
    resetElectrificationResult();
    electrificationRunning = true;
    electrificationElement('controls').disabled = true;
    updateElectrificationControls();
    setElectrificationStatus('Calculating…', 'loading');
    try {
        const result = await ElectrificationScenario.run(fetch, body);
        setElectrificationStatus();
        renderElectrificationResult(result);
    } catch (error) {
        setElectrificationStatus(error.message, 'error');
    } finally {
        electrificationRunning = false;
        electrificationElement('controls').disabled = false;
        updateElectrificationControls();
    }
}

async function initializeElectrificationPanel(onSelectionChange) {
    electrificationChanged = onSelectionChange;
    electrificationElement('add').addEventListener('click', addElectrificationPostcodes);
    electrificationElement('clear').addEventListener('click', () => {
        electrificationSelection.clear();
        resetElectrificationResult();
        electrificationChanged();
    });
    electrificationElement('fraction').addEventListener('input', (event) => {
        electrificationElement('fraction-value').textContent = `${event.target.value}%`;
        resetElectrificationResult();
    });
    electrificationElement('cop').addEventListener('input', resetElectrificationResult);
    electrificationElement('run').addEventListener('click', runElectrificationScenario);
    electrificationElement('chart-select').addEventListener('change', renderElectrificationChart);
    document.querySelectorAll('[data-electrification-view]').forEach((button) => {
        button.addEventListener('click', () => {
            electrificationView = button.dataset.electrificationView;
            const rerun = electrificationResult !== null;
            resetElectrificationResult();
            if (rerun) runElectrificationScenario();
        });
    });
    updateElectrificationControls();
    try {
        const metadata = await ElectrificationScenario.loadMetadata(fetch);
        electrificationViews = ElectrificationScenario.allowedViews(metadata);
    } catch (error) {
        console.warn('Electrification scenario metadata failed:', error);
    }
    if (!electrificationViews.length) {
        setElectrificationStatus('This scenario is not available right now.', 'error');
    }
    updateElectrificationControls();
}
