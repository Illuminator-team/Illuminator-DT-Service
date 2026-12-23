// The heating electrification panel. Loaded before script.js, which calls
// `initializeElectrificationPanel` and asks `electrificationSelection` about the map.
// Every change recalculates the scenario shortly after the last input.
const ELECTRIFICATION_DELAY_MS = 350;
const ELECTRIFICATION_COLORS = Object.freeze({
    before: '#2a78d6', after: '#eb6834', limit: '#0c2340', gas: '#008a17', heatPump: '#6a4ce2'
});
const electrificationSelection = new Set();
// An older cached page has no regions.js; it shows the first region.
const electrificationRegion = typeof Regions === 'undefined' ? {} : Regions.current(window.location.pathname);
let electrificationChanged = () => {};
let electrificationChart = null;
let electrificationResult = null;
let electrificationViews = [];
let electrificationView = 'full';
let electrificationTimer = null;
// Counts the inputs; an answer that belongs to an earlier input is dropped.
let electrificationInput = 0;

const electrificationElement = (id) => document.getElementById(`electrification-${id}`);
const electrificationNumber = (value, digits = 0) => Number(value).toLocaleString('nl-NL', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
});

function setElectrificationStatus(message = '', state = '') {
    const status = electrificationElement('status');
    status.textContent = message;
    status.dataset.state = state;
    electrificationElement('retry').hidden = state !== 'error' || !electrificationSelection.size
        || !electrificationViews.length;
}

function updateElectrificationControls() {
    const names = [...electrificationSelection].sort();
    electrificationElement('count').textContent = String(names.length);
    electrificationElement('chips').innerHTML = names.slice(0, 18).map((name) => (
        `<button type="button" class="chip" data-postcode="${escapeHtml(name)}"`
        + ` aria-label="Remove ${escapeHtml(name)}">${escapeHtml(name)}<span aria-hidden="true">×</span></button>`
    )).join('') + (names.length > 18 ? `<span class="chip-more">+ ${names.length - 18} more</span>` : '');
    electrificationElement('clear').hidden = !names.length;
    electrificationElement('empty').hidden = names.length > 0;
    document.querySelectorAll('[data-electrification-view]').forEach((button) => {
        const view = button.dataset.electrificationView;
        button.disabled = !electrificationViews.includes(view);
        button.title = button.disabled && electrificationViews.length
            ? `Not available for ${electrificationRegion.title} yet` : '';
        button.setAttribute('aria-pressed', String(view === electrificationView));
    });
}

function hideElectrificationResult() {
    electrificationResult = null;
    if (electrificationChart) electrificationChart.destroy();
    electrificationChart = null;
    electrificationElement('output').hidden = true;
    if (electrificationElement('dialog').open) electrificationElement('dialog').close();
}

function updateElectrificationLabels() {
    electrificationElement('fraction-value').textContent = `${electrificationElement('fraction').value}%`;
    electrificationElement('cop-value').textContent = electrificationNumber(electrificationElement('cop').value, 1);
}

function electrificationInputChanged() {
    electrificationInput += 1;
    clearTimeout(electrificationTimer);
    updateElectrificationControls();
    setElectrificationStatus();
    if (!electrificationSelection.size || !electrificationViews.length) {
        hideElectrificationResult();
        return;
    }
    electrificationElement('output').dataset.state = 'outdated';
    electrificationTimer = setTimeout(runElectrificationScenario, ELECTRIFICATION_DELAY_MS);
}

function electrificationSelectionChanged() {
    electrificationChanged();
    electrificationInputChanged();
}

function toggleElectrificationPostcode(value) {
    const postcode = ElectrificationScenario.normalizePostcode(value);
    if (!electrificationSelection.delete(postcode)) electrificationSelection.add(postcode);
    electrificationSelectionChanged();
}

function addElectrificationPostcode(value) {
    electrificationSelection.add(ElectrificationScenario.normalizePostcode(value));
    electrificationSelectionChanged();
}

function addElectrificationPostcodes() {
    const input = electrificationElement('input');
    const { postcodes, invalid } = ElectrificationScenario.parsePostcodes(input.value);
    postcodes.forEach((postcode) => electrificationSelection.add(postcode));
    if (postcodes.length) electrificationSelectionChanged();
    input.value = invalid.join(' ');
    electrificationElement('input-error').textContent = invalid.length
        ? `Not a postcode: ${invalid.slice(0, 8).join(', ')}` : '';
}

// Whole neighbourhoods or supply areas that can be selected at once.
async function initializeElectrificationGroups() {
    const box = electrificationElement('groups');
    if (!box || !electrificationRegion.groups) return;
    try {
        const response = await fetch(electrificationRegion.groups);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const { groups } = await response.json();
        groups.forEach(({ name, postcodes }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'group-btn';
            button.textContent = `+ ${name}`;
            button.title = `Add all ${postcodes.length} postcodes`;
            button.addEventListener('click', () => {
                postcodes.forEach((postcode) => electrificationSelection.add(postcode));
                electrificationSelectionChanged();
            });
            box.append(button);
        });
        box.hidden = false;
    } catch (error) {
        console.warn('Postcode groups failed to load:', error);
    }
}

function electrificationRow(label, ...values) {
    const cells = values.map((value) => `<td>${escapeHtml(value)}</td>`).join('');
    return `<tr><th scope="row">${escapeHtml(label)}</th>${cells}</tr>`;
}

// Without gas use in the data every figure would be 0, which reads as "no effect".
const hasElectrificationResult = (result) => result.heat.gas_use_m3_before > 0;

const ELECTRIFICATION_LIMITS_OF_RESULT = `<p class="electrification-warning">Transformers and cables in the neighbourhoods
    are not assessed; they can be full earlier than the station. The heat demand follows the weather of 2023, a mild year,
    with one fixed COP: in a cold winter the peak is higher.</p>`;

// The map shows the standard use, the scenario the use in the weather of one year.
function electrificationWeatherNote({ gas_use_m3_before: used, gas_use_m3_standard_year: standard }) {
    if (!(standard > 0)) return '';
    const change = Math.round(100 * (used / standard - 1));
    return `The gas use follows the weather of 2023, a mild year. In a year with average weather it would be
        ${electrificationNumber(standard)} m³, as on the gas map; here it is ${Math.abs(change)}% ${change > 0 ? 'more' : 'less'}.`;
}

function electrificationHeatMarkup(result) {
    const heat = result.heat;
    const saved = heat.gas_use_m3_before - heat.gas_use_m3_after;
    const excluded = ElectrificationScenario.excludedSummary(result.excluded);
    const noGas = ElectrificationScenario.noGasSummary(result.flagged, result.postcodes_selected);
    const leftOut = excluded.length ? `Limited data: ${escapeHtml(excluded.join('; '))}.` : '';
    if (!hasElectrificationResult(result)) {
        return `<div class="card"><strong>No result for this selection</strong>
            <p class="electrification-warning">${noGas ? `${escapeHtml(noGas)} ${escapeHtml(electrificationRegion.noGasNote || '')}`
        : 'There is no gas use in the data for the selected postcodes.'}</p>
            ${leftOut ? `<p class="electrification-note">${leftOut}</p>` : ''}</div>`;
    }
    return `
        <div class="tiles">
            <div class="tile"><span>Gas saved</span>
                <strong>${electrificationNumber(saved)}</strong><small>m³ per year</small></div>
            <div class="tile"><span>Added electricity</span>
                <strong>${electrificationNumber(heat.added_electricity_kwh / 1000)}</strong><small>MWh per year</small></div>
        </div>
        ${noGas ? `<p class="electrification-warning">${escapeHtml(noGas)} ${escapeHtml(electrificationRegion.noGasNote || '')}</p>` : ''}
        <details class="more"><summary>Before and after</summary>
            <table class="electrification-table">
                <thead><tr><th>Per year</th><th>Before</th><th>After</th></tr></thead>
                <tbody>
                    ${electrificationRow('Gas (m³)', electrificationNumber(heat.gas_use_m3_before), electrificationNumber(heat.gas_use_m3_after))}
                    ${electrificationRow('Heat from gas (MWh)', electrificationNumber(heat.gas_heat_kwh_before / 1000), electrificationNumber(heat.gas_heat_kwh_after / 1000))}
                </tbody>
            </table>
        </details>
        <p class="electrification-note">${electrificationNumber(result.postcodes_with_gas_data)} of
            ${electrificationNumber(result.postcodes_selected)} postcodes in the totals.
            ${leftOut}
            ${electrificationWeatherNote(heat)}</p>`;
}

function electrificationBadge(area) {
    const state = ElectrificationScenario.limitState(area);
    const badges = {
        above: ['critical', '▲', 'Modelled load above capacity'],
        depends: ['warning', '◆', 'Around the capacity'],
        within: ['neutral', '●', 'Modelled load below capacity']
    };
    if (!badges[state]) return '';
    const [tone, icon, text] = badges[state];
    return `<span class="badge" data-tone="${tone}"><span aria-hidden="true">${icon}</span> ${text}</span>`;
}

function electrificationPeakMarkup(area) {
    if (!area.series || !area.limit) return '';
    const before = Math.max(...area.series.daily.max_before_mw);
    const after = Math.max(...area.series.daily.max_after_mw);
    const scale = Math.max(before, after, area.limit.value) * 1.08;
    const width = (value) => `${Math.max(0, 100 * value / scale).toFixed(2)}%`;
    const bar = (label, value, kind) => `
        <span>${label}</span>
        <div class="peak-track"><i data-kind="${kind}" style="width:${width(value)}"></i>
            <b style="left:${width(area.limit.value)}"></b></div>
        <strong>${electrificationNumber(value, 1)} MW</strong>`;
    return `
        <div class="peak-title">Highest modelled load <span>│ capacity ${electrificationNumber(area.limit.value, 1)} MW</span></div>
        <div class="peak">${bar('Before', before, 'before')}${bar('After', after, 'after')}</div>`;
}

function electrificationCongestionMarkup(area) {
    if (!area.congestion) return '';
    const main = area.congestion[0];
    const tables = area.congestion.map((item) => `
        <table class="electrification-table">
            <thead><tr><th>Capacity ${electrificationNumber(item.limit_mw, 1)} MW (power factor ${electrificationNumber(item.power_factor, 2)})</th><th>Before</th><th>After</th></tr></thead>
            <tbody>
                ${electrificationRow('Hours above capacity', ElectrificationScenario.roundedHours(item.before.hours), ElectrificationScenario.roundedHours(item.after.hours))}
                ${electrificationRow('Energy above capacity (MWh)', electrificationNumber(item.before.energy_mwh), electrificationNumber(item.after.energy_mwh))}
                ${electrificationRow('Highest overload (MW)', electrificationNumber(item.before.max_overload_mw, 1), electrificationNumber(item.after.max_overload_mw, 1))}
                ${electrificationRow('Highest overload (% of capacity)', electrificationNumber(item.before.max_overload_pct_of_limit), electrificationNumber(item.after.max_overload_pct_of_limit))}
            </tbody>
        </table>`).join('');
    return `
        <div class="station-hours"><span>Hours above capacity per year, modelled</span>
            <strong>${ElectrificationScenario.roundedHours(main.before.hours)} → ${ElectrificationScenario.roundedHours(main.after.hours)}</strong></div>
        <p class="electrification-note">${main.before.hours > 0 ? 'This station is above its capacity in the model before any change. ' : ''}A
            small difference in the modelled load can change these hours a lot.</p>
        <details class="more"><summary>All congestion figures</summary>${tables}</details>`;
}

function electrificationAreaMarkup(area) {
    const share = area.added_peak_pct_of_limit === null
        ? '' : `<small>${area.added_peak_pct_of_limit > 0 && area.added_peak_pct_of_limit < 1 ? 'less than 1'
            : electrificationNumber(area.added_peak_pct_of_limit)}% of the capacity</small>`;
    const limit = area.limit
        ? `Published capacity ${electrificationNumber(area.limit.value, 1)} MW at power factor 1 (${escapeHtml(area.limit.year)})`
        : 'Capacity not published';
    const total = electrificationRegion.areaPostcodes?.[area.supply_area_id];
    const missing = area.station_status === 'no_station_series'
        ? '<p class="electrification-note">Heat results only: there is no modelled station load for this supply area.</p>' : '';
    return `
        <section class="station">
            <header><h4>${escapeHtml(area.supply_area_id)}</h4>${electrificationBadge(area)}</header>
            <p class="electrification-note">${electrificationNumber(area.postcodes_included)} selected of
                ${electrificationNumber(area.postcodes_in_area)} postcodes in ${escapeHtml(electrificationRegion.title || 'this region')}.
                ${total > area.postcodes_in_area ? `The whole supply area has ${electrificationNumber(total)} postcodes. New heat
                pumps in the other municipalities are not included.` : ''} ${limit}.</p>
            <div data-waiting-list="${escapeHtml(area.supply_area_id)}"></div>
            <div class="station-added">
                <div><span>Added peak</span><strong>${electrificationNumber(area.added_peak_kw)} kW</strong>${share}</div>
                <div><span>Added electricity</span><strong>${electrificationNumber(area.added_electricity_kwh / 1000)} MWh</strong><small>per year</small></div>
            </div>
            ${area.added_peak_kw > 0 ? `<p class="electrification-note">Added peak: the highest demand of the added heat pumps.${area.series
        ? ' The highest station load can rise by less, because the two peaks can fall at different moments.' : ''}</p>` : ''}
            ${electrificationPeakMarkup(area)}${missing}${electrificationCongestionMarkup(area)}
        </section>`;
}

const electrificationWaitingLists = new Map();
function electrificationWaitingMarkup(list) {
    // Silence would read as "no waiting list".
    if (list?.mw == null) {
        return `<p class="electrification-note">The waiting list of this station is not in our data. There can be one.</p>`;
    }
    if (list.mw === 0) return '<p class="electrification-note">Waiting list for more electricity use: 0 MW.</p>';
    return `<p class="electrification-warning">Waiting list for more electricity use:
        ${electrificationNumber(list.mw, 1)} MW, ${electrificationNumber(list.requests)} requests (${escapeHtml(list.year)}).
        Expected to be solved in ${escapeHtml(list.solved || 'an unknown year')} by the grid operator and
        ${escapeHtml(list.solvedTennet || 'an unknown year')} by TenneT. A load below the capacity does not mean that there is
        room for new connections.</p>`;
}

// The waiting list comes from the capacity map layer, so the card and the layer always agree.
function showElectrificationWaitingLists() {
    document.querySelectorAll('[data-waiting-list]').forEach(async (box) => {
        const id = box.dataset.waitingList;
        if (!electrificationWaitingLists.has(id)) {
            electrificationWaitingLists.set(id, ElectrificationScenario.loadWaitingList(fetch, id));
        }
        try {
            box.innerHTML = electrificationWaitingMarkup(await electrificationWaitingLists.get(id));
        } catch (error) {
            console.warn('Waiting list failed to load:', error);
            electrificationWaitingLists.delete(id);
            box.innerHTML = '<p class="electrification-note">The waiting list of this station could not be loaded.</p>';
        }
    });
}

function electrificationChartChoices(result) {
    const choices = [];
    result.supply_areas.forEach((area, index) => {
        if (!area.series) return;
        choices.push({ value: `daily:${index}`, label: `${area.supply_area_id}: highest modelled load per day` });
        choices.push({ value: `week:${index}`, label: `${area.supply_area_id}: modelled load, peak week` });
    });
    choices.push({ value: 'heat', label: 'Heating per day (selected postcodes)' });
    return choices;
}

function electrificationChartData(result, choice) {
    const line = (label, data, color, extra = {}) => ({
        label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, ...extra
    });
    if (choice === 'heat') {
        // `pump` only covers the heat moved from gas; a server before 0.7.0 does not send it.
        const { start_date: start, gas_input_kwh: gas, added_heat_pump_electricity_kwh: pump } = result.daily;
        const mwh = (values) => values.map((value) => value / 1000);
        return {
            unit: 'MWh per day',
            timeUnit: 'month',
            datasets: [
                line('Gas used (energy content, before boiler losses)', ElectrificationScenario.dailyPoints(start, mwh(gas)), ELECTRIFICATION_COLORS.gas),
                ...(pump ? [line('Added heat pumps (electricity)', ElectrificationScenario.dailyPoints(start, mwh(pump)), ELECTRIFICATION_COLORS.heatPump)] : [])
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
    // The first dataset is drawn on top; "Before" is the thinner line over "After".
    const datasets = [
        line('Before (modelled)', before, ELECTRIFICATION_COLORS.before, { borderWidth: 1.5 }),
        line('After (modelled)', after, ELECTRIFICATION_COLORS.after)
    ];
    if (area.limit) {
        const ends = [before[0].x, before[before.length - 1].x];
        datasets.push(line(
            'Published capacity at power factor 1', ends.map((x) => ({ x, y: area.limit.value })),
            ELECTRIFICATION_COLORS.limit, { borderDash: [6, 4], borderWidth: 1.5 }
        ));
    }
    return { unit: 'MW', timeUnit: kind === 'daily' ? 'month' : 'day', datasets };
}

function renderElectrificationChart() {
    if (!electrificationResult) return;
    const select = electrificationElement('chart-select');
    const choice = select.value;
    electrificationElement('dialog-title').textContent = select.selectedOptions[0].text;
    const { unit, timeUnit, datasets } = electrificationChartData(electrificationResult, choice);
    const font = { size: electrificationElement('dialog').open ? 13 : 10 };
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
                    time: {
                        unit: timeUnit,
                        tooltipFormat: timeUnit === 'month' ? 'd MMM' : 'd MMM HH:mm',
                        displayFormats: { month: 'MMM', day: 'd MMM' }
                    },
                    grid: { display: false },
                    ticks: { font, maxRotation: 0 }
                },
                y: {
                    title: { display: true, text: unit, font },
                    grid: { color: '#eceef4' },
                    border: { display: false },
                    ticks: { font }
                }
            },
            plugins: {
                legend: { position: 'top', align: 'start', labels: { boxWidth: 14, boxHeight: 2, font } },
                tooltip: {
                    callbacks: {
                        label: ({ dataset, parsed }) => `${dataset.label}: ${electrificationNumber(parsed.y, 2)}`
                    }
                }
            }
        }
    });
}

function renderElectrificationResult(result) {
    const earlierChoice = electrificationResult ? electrificationElement('chart-select').value : null;
    const earlierArea = electrificationResult?.supply_areas[Number(earlierChoice?.split(':')[1])]?.supply_area_id;
    const earlierHadSeries = electrificationResult?.supply_areas.some((area) => area.series);
    electrificationResult = result;
    const synthetic = result.provenance.synthetic ? 'INVENTED TEST DATA. ' : '';
    const station = result.view === 'added_load' ? ''
        : ' Station load is modelled by the Illuminator project from its consumption, solar and wind models,'
            + ' not measured, and includes grid losses. An area can be above its capacity before any change.'
            + ' "Around the capacity" means that the result depends on the assumed power factor.';
    const limitSources = [...new Set(result.supply_areas.filter((area) => area.limit)
        .map((area) => area.limit.source))];
    const limits = limitSources.length ? ` Capacity: ${escapeHtml(limitSources.join(', '))}.` : '';
    electrificationElement('summary').innerHTML = electrificationHeatMarkup(result);
    const complete = hasElectrificationResult(result);
    electrificationElement('chart-card').hidden = !complete;
    electrificationElement('sources').hidden = !complete;
    electrificationElement('stations').innerHTML = complete
        ? ELECTRIFICATION_LIMITS_OF_RESULT + result.supply_areas.map((area) => electrificationAreaMarkup(area)).join('') : '';
    showElectrificationWaitingLists();
    electrificationElement('sources').innerHTML = `${synthetic}Model year ${escapeHtml(result.provenance.load_year)}.
        Added load is before grid losses.${station}${limits}
        ${escapeHtml(electrificationRegion.note || '')}`;
    // Keep the chosen chart when only the numbers changed.
    const choices = electrificationChartChoices(result);
    const kind = earlierChoice?.split(':')[0];
    const areaIndex = result.supply_areas.findIndex((area) => area.supply_area_id === earlierArea);
    const keepHeat = kind === 'heat' && earlierHadSeries;
    const wanted = keepHeat ? 'heat' : areaIndex >= 0 ? `${kind}:${areaIndex}` : null;
    const select = electrificationElement('chart-select');
    select.innerHTML = choices
        .map(({ value, label }) => `<option value="${value}">${escapeHtml(label)}</option>`).join('');
    select.value = choices.some(({ value }) => value === wanted) ? wanted : choices[0].value;
    electrificationElement('output').hidden = false;
    electrificationElement('output').dataset.state = 'current';
    if (complete) renderElectrificationChart();
}

async function runElectrificationScenario() {
    clearTimeout(electrificationTimer);
    const input = electrificationInput;
    setElectrificationStatus('Calculating…', 'loading');
    try {
        const body = ElectrificationScenario.buildRequest(electrificationSelection, {
            fraction: Number(electrificationElement('fraction').value) / 100,
            cop: Number(electrificationElement('cop').value),
            view: electrificationView,
            region: electrificationRegion.scenarioRegion
        });
        const result = await ElectrificationScenario.run(fetch, body);
        if (input !== electrificationInput) return;
        setElectrificationStatus();
        renderElectrificationResult(result);
    } catch (error) {
        if (input !== electrificationInput) return;
        hideElectrificationResult();
        setElectrificationStatus(error.message, 'error');
    }
}

function initializeElectrificationChartDialog() {
    const dialog = electrificationElement('dialog');
    const chart = electrificationElement('chart');
    const home = chart.parentElement;
    electrificationElement('enlarge').addEventListener('click', () => {
        dialog.showModal();
        electrificationElement('dialog-body').append(chart);
        renderElectrificationChart();
    });
    electrificationElement('dialog-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
        home.append(chart);
        renderElectrificationChart();
    });
}

async function initializeElectrificationPanel(onSelectionChange) {
    electrificationChanged = onSelectionChange;
    electrificationElement('form').addEventListener('submit', (event) => {
        event.preventDefault();
        addElectrificationPostcodes();
    });
    electrificationElement('chips').addEventListener('click', (event) => {
        const chip = event.target.closest('[data-postcode]');
        if (chip) toggleElectrificationPostcode(chip.dataset.postcode);
    });
    electrificationElement('clear').addEventListener('click', () => {
        electrificationSelection.clear();
        electrificationSelectionChanged();
    });
    ['fraction', 'cop'].forEach((id) => {
        electrificationElement(id).addEventListener('input', () => {
            updateElectrificationLabels();
            electrificationInputChanged();
        });
    });
    // A browser can restore the sliders of an earlier visit, also after this script ran.
    window.addEventListener('pageshow', updateElectrificationLabels);
    updateElectrificationLabels();
    electrificationElement('retry').addEventListener('click', runElectrificationScenario);
    electrificationElement('chart-select').addEventListener('change', renderElectrificationChart);
    document.querySelectorAll('[data-electrification-view]').forEach((button) => {
        button.addEventListener('click', () => {
            electrificationView = button.dataset.electrificationView;
            electrificationInputChanged();
        });
    });
    initializeElectrificationChartDialog();
    initializeElectrificationGroups();
    if (electrificationRegion.openPoints) {
        const box = electrificationElement('open-points');
        box.querySelector('ul').innerHTML = electrificationRegion.openPoints
            .map((point) => `<li>${escapeHtml(point)}</li>`).join('');
        box.hidden = false;
    }
    if (electrificationRegion.example) electrificationElement('input').placeholder = electrificationRegion.example;
    updateElectrificationControls();
    try {
        const metadata = await ElectrificationScenario.loadMetadata(fetch);
        electrificationViews = ElectrificationScenario.allowedViews(
            metadata, electrificationRegion.scenarioRegion
        );
    } catch (error) {
        console.warn('Electrification scenario metadata failed:', error);
    }
    if (!electrificationViews.length) {
        updateElectrificationControls();
        setElectrificationStatus('This scenario is not available right now.', 'error');
        return;
    }
    if (!electrificationViews.includes(electrificationView)) {
        electrificationView = electrificationViews[electrificationViews.length - 1];
    }
    // Postcodes may have been picked while the metadata was loading.
    electrificationInputChanged();
}
