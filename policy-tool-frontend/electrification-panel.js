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
// The added load does not depend on the station loads, so the page opens with it.
let electrificationView = 'added_load';
// Policy 1 of view D: the sliders at the moment that the user started to compare.
let electrificationPinned = null;
let electrificationMaxGroups = 0;
// The winters of the server, and the one that all figures and charts follow.
let electrificationWinters = [];
let electrificationWinter = null;
let electrificationTimer = null;
// Counts the inputs; an answer that belongs to an earlier input is dropped.
let electrificationInput = 0;

const electrificationElement = (id) => document.getElementById(`electrification-${id}`);
const electrificationNumber = (value, digits = 0) => Number(value).toLocaleString('nl-NL', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
});
// '1 request', '2 requests'
const electrificationCount = (count, word) => `${electrificationNumber(count)} ${word}${count === 1 ? '' : 's'}`;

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
        button.hidden = !electrificationViews.includes(view);
        button.setAttribute('aria-pressed', String(view === electrificationView));
    });
    // One view is no choice.
    electrificationElement('views').hidden = electrificationViews.length < 2;
    // View D always shows every winter.
    electrificationElement('winter-choice').hidden = electrificationWinters.length < 2 || electrificationView === 'impact';
    document.querySelectorAll('[data-electrification-winter]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.electrificationWinter === electrificationWinter));
    });
}

const electrificationWinterName = (id, year) => `${id === 'cold' ? 'Cold winter' : id === 'mild' ? 'Mild winter' : 'Winter'} (${year})`;

function showElectrificationWinters() {
    electrificationElement('winters').innerHTML = electrificationWinters.map(({ id, year }) => (
        `<button type="button" data-electrification-winter="${escapeHtml(id)}">${escapeHtml(electrificationWinterName(id, year))}</button>`
    )).join('');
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

// Another year than that of the station load: a colder one, chosen for its peak.
const isElectrificationWinterOther = (result) => Boolean(result.winter)
    && result.winter.weather_year !== result.provenance.load_year;

// Only for stations with a station load on the screen, by name, so nobody reads it as a note about every station.
function electrificationWindNote(result) {
    const note = electrificationRegion.windNote;
    const shown = result.supply_areas.filter((area) => note?.stations.includes(area.supply_area_id)
        && (area.series || area.congestion)).map((area) => area.supply_area_id);
    return shown.length ? ` ${shown.join(', ')}: ${note.text}` : '';
}

// Why this region shows no station loads; not when the server does release them, also not in a view without them.
const showsElectrificationLoadNote = (areas, view) => Boolean(electrificationRegion.loadNote)
    && !electrificationViews.some((name) => name === 'metrics' || name === 'full')
    && !(view && view !== 'added_load') && !areas.some((area) => area.series || area.congestion);

// Above everything else in the views with a station load.
const electrificationLoadWarning = (result) => (electrificationRegion.loadWarning && result.view !== 'added_load'
    ? `<p class="electrification-warning"><b>${escapeHtml(electrificationRegion.loadWarning)}</b></p>` : '');

function electrificationLimitsMarkup(result) {
    const year = result.provenance.load_year;
    const weather = !result.winter ? `The heat demand follows the weather of ${year}, a mild year, with one fixed COP: in a cold winter the peak is
            higher.`
        : isElectrificationWinterOther(result) ? `The added heat pumps follow the weather of ${result.winter.weather_year}. In the 34 years from 1992 to
            2025, only 1997 and 2012 had such a high peak. The real peak can be higher: electric backup heating is not
            included${result.supply_areas.some((area) => area.series || area.congestion)
        ? `, and the load before the change keeps the weather of ${year}` : ''}.`
            : `The heat demand follows the weather of ${year}, a mild year. In a cold winter the peak is higher.`;
    return `<p class="electrification-warning">Transformers and cables in the neighbourhoods are not assessed; they can be
        full earlier than the station. ${weather}${escapeHtml(electrificationWindNote(result))}</p>
        ${showsElectrificationLoadNote(result.supply_areas, result.view) ? `<p class="electrification-note">${escapeHtml(electrificationRegion.loadNote)}</p>` : ''}`;
}

// The map shows the standard use, the scenario the use in the weather of one year.
function electrificationWeatherNote({ gas_use_m3_before: used, gas_use_m3_standard_year: standard }, year = 2023) {
    if (!(standard > 0)) return '';
    const change = Math.round(100 * (used / standard - 1));
    return `The gas use follows the weather of ${year}: ${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than the
        ${electrificationNumber(standard)} m³ in a year with average weather. The gas map shows figures for average weather.`;
}

// The slider is an average over the load year; this is what it becomes in the chosen winter.
function electrificationEfficiencyMarkup(result) {
    const winter = result.winter;
    if (!winter || winter.cop_year == null) return '';
    if (!(result.electrified_fraction > 0)) {
        return '<p class="electrification-note">At 0% no gas heating is replaced, so the efficiency changes nothing.</p>';
    }
    return `<p class="electrification-note">Efficiency (COP) in the weather of ${winter.weather_year}: ${electrificationNumber(winter.cop_year, 1)}
        on average, and ${electrificationNumber(winter.cop_at_peak, 1)} in the hour with the highest demand, at
        ${electrificationNumber(winter.outdoor_c_at_peak)} °C.</p>`;
}

// The notes on the gas figures belong to one data package. With another package only its name is shown.
function electrificationSourceNote({ provenance }) {
    const expected = electrificationRegion.energyPackage;
    return expected && provenance.package_version !== expected
        ? `Gas use: data package ${provenance.package_version}.` : electrificationRegion.note || '';
}

// How many selected postcodes have a gas average that comes from several postcodes or from few connections.
function electrificationSharedNote({ provenance }, postcodes, rows) {
    if (!rows || rows.package_version !== provenance.package_version) return '';
    const shared = [...postcodes].map((pc) => rows.postcodes[pc]?.gas).filter(Boolean);
    const single = shared.filter(([from, to]) => from === to).length;
    const parts = [
        shared.length - single ? `an average shared with neighbouring postcodes for ${electrificationNumber(shared.length - single)}` : '',
        single ? `an average of fewer than 20 connections for ${electrificationNumber(single)}` : ''
    ].filter(Boolean);
    return parts.length ? `<p class="electrification-note">Gas use of the ${electrificationNumber([...postcodes].length)} selected
        postcodes: ${parts.join(' and ')}. The result is less certain there.</p>` : '';
}

const electrificationRowsNote = (result) => electrificationSharedNote(
    result, electrificationSelection, typeof energyRows === 'undefined' ? null : energyRows
);

// Above the figures when a large part of the selection is missing in them.
function electrificationMissingMarkup({ postcodes_selected: selected, postcodes_with_gas_data: known }) {
    const missing = selected - known;
    return missing >= 0.1 * selected && missing > 0 ? `<p class="electrification-warning"><b>${electrificationNumber(missing)} of
        ${electrificationNumber(selected)} selected postcodes have no data; the added load is too low.</b></p>` : '';
}

// Which selected postcodes count as zero or not at all.
function electrificationDataNotes(result) {
    const excluded = ElectrificationScenario.excludedSummary(result.excluded);
    const noGas = ElectrificationScenario.noGasSummary(result.flagged, result.postcodes_selected);
    return `${noGas ? `<p class="electrification-warning">${escapeHtml(noGas)} ${escapeHtml(electrificationRegion.noGasNote || '')}</p>` : ''}
        ${excluded.length ? `<p class="electrification-note">Limited data: ${escapeHtml(excluded.join('; '))}.</p>` : ''}
        ${electrificationRowsNote(result)}`;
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
    const period = result.winter ? `in the weather of ${result.winter.weather_year}` : 'per year';
    return `${electrificationMissingMarkup(result)}
        <div class="tiles">
            <div class="tile"><span>Gas saved</span>
                <strong>${electrificationNumber(saved)}</strong><small>m³ ${period}</small></div>
            <div class="tile"><span>Added electricity</span>
                <strong>${electrificationNumber(heat.added_electricity_kwh / 1000)}</strong><small>MWh ${period}</small></div>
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
            ${electrificationWeatherNote(heat, result.winter?.weather_year)}</p>
        ${electrificationRowsNote(result)}
        ${electrificationEfficiencyMarkup(result)}`;
}

function electrificationBadge(area, chosenWinter) {
    const state = ElectrificationScenario.limitState(area, chosenWinter);
    const badges = {
        above: ['critical', '▲', 'Modelled load above capacity'],
        can: ['critical', '▲', 'Can go above capacity in a cold winter'],
        // Below the capacity is no reassurance, because the model can be too low.
        depends: ['warning', '◆', 'Around the capacity']
    };
    if (state === null) return '';
    const [tone, icon, text] = badges[state] ?? ['neutral', '?', 'No conclusion from our model'];
    return `<span class="badge" data-tone="${tone}"><span aria-hidden="true">${icon}</span> ${text}</span>`;
}

// The highest load after the change in one winter: one number, or a range when the date of the cold spell matters.
function electrificationHighestLoad(winter) {
    const [low, high] = [winter.max_after_mw, winter.busiest_days?.max_after_mw ?? winter.max_after_mw];
    const [from, to] = [low, high].map((value) => electrificationNumber(value, 1));
    return { low, high, text: from === to ? to : `${from} to ${to}` };
}

function electrificationPeakMarkup(area, chosenWinter) {
    if (!area.series || !area.limit) return '';
    const before = Math.max(...area.series.daily.max_before_mw);
    const chosen = area.winters?.find((winter) => winter.winter_id === chosenWinter);
    const after = chosen ? electrificationHighestLoad(chosen)
        : electrificationHighestLoad({ max_after_mw: Math.max(...area.series.daily.max_after_mw) });
    const scale = Math.max(before, after.high, area.limit.value) * 1.08;
    const width = (value) => `${Math.max(0, 100 * value / scale).toFixed(2)}%`;
    const bar = (label, { low, high, text }, kind) => `
        <span>${label}</span>
        <div class="peak-track"><i data-kind="${kind}" data-range="true" style="width:${width(high)}"></i>
            <i data-kind="${kind}" style="width:${width(low)}"></i>
            <b style="left:${width(area.limit.value)}"></b></div>
        <strong>${text} MW</strong>`;
    return `
        <div class="peak-title">Highest modelled load <span>│ capacity ${electrificationNumber(area.limit.value, 1)} MW</span></div>
        <div class="peak">${bar('Before', electrificationHighestLoad({ max_after_mw: before }), 'before')}${bar('After', after, 'after')}</div>`;
}

// A bare 0 reads as "there is room", but the model can be too low. `busiest` is the overload with the cold spell on the
// busiest days of the station, `near` whether the load is above the capacity at the other power factor.
function electrificationHours(hours, busiest = 0, near = false) {
    if (hours > 0) return ElectrificationScenario.roundedHours(hours);
    if (busiest > 0) return 'only on the busiest days';
    return near ? 'around the capacity' : 'none in the model';
}

// The hours of one winter at power factor 1.
function electrificationWinterHours({ after, busiest_days: busiest }) {
    const overload = busiest?.max_overload_mw ?? [];
    return electrificationHours(after[0].hours, overload[0], after.some(({ hours }) => hours > 0) || overload.some((mw) => mw > 0));
}

function electrificationHoursNote({ before }, shown) {
    const elsewhere = 'Look at the capacity needed according to the grid operator and at the waiting list above.';
    if (shown === 'none in the model') {
        return `The model does not reach the capacity. That does not mean that there is room: the modelled load can be too low.
            ${elsewhere}`;
    }
    if (shown === 'only on the busiest days') {
        return `None with the cold spell in early February. With a cold spell on the busiest days of this station the model does go
            above the capacity. ${elsewhere}`;
    }
    if (shown === 'around the capacity') {
        return `The modelled load comes close to the capacity: at power factor 1 it stays just below, at 0,95 it goes above. ${elsewhere}`;
    }
    return `${before.hours > 0 ? 'This station is above its capacity in the model before any change. ' : ''}A small difference in
        the modelled load can change these hours a lot.`;
}

function electrificationCongestionMarkup(area, chosenWinter) {
    if (!area.congestion) return '';
    const cold = area.winters?.find((winter) => winter.winter_id === chosenWinter)?.busiest_days;
    const main = area.congestion[0];
    const shown = electrificationWinterHours({ after: area.congestion.map((item) => item.after), busiest_days: cold });
    const tables = area.congestion.map((item, index) => `
        <table class="electrification-table">
            <thead><tr><th>Capacity ${electrificationNumber(item.limit_mw, 1)} MW (power factor ${electrificationNumber(item.power_factor, 2)})</th><th>Before</th><th>After</th></tr></thead>
            <tbody>
                ${electrificationRow('Hours above capacity', electrificationHours(item.before.hours), electrificationHours(item.after.hours, cold?.max_overload_mw?.[index]))}
                ${electrificationRow('Energy above capacity (MWh)', electrificationNumber(item.before.energy_mwh), electrificationNumber(item.after.energy_mwh))}
                ${electrificationRow('Highest overload (MW)', electrificationNumber(item.before.max_overload_mw, 1), electrificationNumber(item.after.max_overload_mw, 1))}
                ${electrificationRow('Highest overload (% of capacity)', electrificationNumber(item.before.max_overload_pct_of_limit), electrificationNumber(item.after.max_overload_pct_of_limit))}
            </tbody>
        </table>`).join('');
    return `
        <div class="station-hours"><span>Hours above capacity per year, modelled</span>
            <strong>${main.after.hours > 0 ? `${electrificationHours(main.before.hours, 0, area.congestion.some((item) => item.before.hours > 0))} → ` : ''}${escapeHtml(shown)}</strong></div>
        <p class="electrification-note">${cold && main.after.hours > 0 ? 'Only with the cold spell in early February; see the note above. ' : ''}${electrificationHoursNote(main, shown)}</p>
        <details class="more"><summary>All congestion figures</summary>${tables}</details>`;
}

// Both winters side by side, so the choice above never hides the other one.
function electrificationWintersMarkup(area, chosen) {
    if (!(area.winters?.length > 1)) return '';
    const winters = [...area.winters].reverse();
    const row = (label, value) => electrificationRow(label, ...winters.map(value));
    return `
        <table class="electrification-table winters">
            <thead><tr><th>After the change</th>${winters.map(({ winter_id: id, weather_year: year }) => (
        `<th${id === chosen ? ' data-chosen="true"' : ''}>${escapeHtml(electrificationWinterName(id, year))}</th>`)).join('')}</tr></thead>
            <tbody>
                ${row('Added peak (kW)', (winter) => electrificationNumber(winter.added_peak_kw))}
                ${winters.every((winter) => winter.max_after_mw != null)
        ? row('Highest station load (MW)', (winter) => electrificationHighestLoad(winter).text) : ''}
                ${winters.every((winter) => winter.after)
        ? row('Hours above capacity', electrificationWinterHours) : ''}
            </tbody>
        </table>
        ${winters.some((winter) => winter.after && electrificationWinterHours(winter) === 'none in the model') ? `<p class="electrification-note">"None in the model"
            does not mean that there is room on the grid.</p>` : ''}
        ${winters.some((winter) => winter.busiest_days) ? `<p class="electrification-note">The hours for 2012 count only with
            the cold spell in early February, as in that year; on other dates they can be higher.
            ${winters.every((winter) => winter.max_after_mw != null) ? `A range runs from those dates to a cold spell on the
            busiest days of this station, which is an upper estimate for this station load.` : ''}
            ${winters.find((winter) => winter.winter_id === chosen)?.busiest_days
        ? 'The status above also covers a cold spell on the busiest days.'
        : 'The status above is for the mild winter. Choose the cold winter to include a cold spell.'}</p>` : ''}`;
}

function electrificationAreaMarkup(area, chosenWinter = null, view = null) {
    const share = area.added_peak_pct_of_limit === null
        ? '' : `<small>${area.added_peak_pct_of_limit > 0 && area.added_peak_pct_of_limit < 1 ? 'less than 1'
            : electrificationNumber(area.added_peak_pct_of_limit)}% of the capacity</small>`;
    const limit = area.limit
        ? `Published capacity ${electrificationNumber(area.limit.value, 1)} MW at power factor 1 (${escapeHtml(area.limit.year)})`
        : 'Capacity not published';
    const total = electrificationRegion.areaPostcodes?.[area.supply_area_id];
    const year = area.winters?.find((winter) => winter.winter_id === chosenWinter)?.weather_year;
    const stationNote = electrificationRegion.stationNotes?.[area.supply_area_id];
    const missing = area.station_status !== 'no_station_series' || showsElectrificationLoadNote([area], view) ? ''
        : `<p class="electrification-note">${escapeHtml(stationNote?.noLoad
            || 'Heat results only: there is no modelled station load for this supply area.')}</p>`;
    return `
        <section class="station">
            <header><h4>${escapeHtml(area.supply_area_id)}</h4></header>
            <div data-waiting-list="${escapeHtml(area.supply_area_id)}"></div>
            <p class="electrification-note">${electrificationNumber(area.postcodes_included)} selected of
                ${electrificationNumber(area.postcodes_in_area)} postcodes in ${escapeHtml(electrificationRegion.title || 'this region')}.
                ${total > area.postcodes_in_area ? `The whole supply area has ${electrificationNumber(total)} postcodes. New heat
                pumps in the other municipalities are not included.` : ''} ${limit}.</p>
            ${stationNote?.always ? `<p class="electrification-warning">${escapeHtml(stationNote.always)}</p>` : ''}
            <div class="station-added">
                <div><span>Added peak</span><strong>${electrificationNumber(area.added_peak_kw)} kW</strong>${share}</div>
                <div><span>Added electricity</span><strong>${electrificationNumber(area.added_electricity_kwh / 1000)} MWh</strong><small>${year ? `in the weather of ${year}` : 'per year'}</small></div>
            </div>
            ${area.added_peak_kw > 0 ? `<p class="electrification-note">Added peak: the highest demand of the added heat pumps.${area.series
        ? ' The highest station load can rise by less, because the two peaks can fall at different moments.' : ''}</p>` : ''}
            ${area.congestion ? `<div class="station-model"><h5>Our modelled load</h5>${electrificationBadge(area, chosenWinter)}</div>` : ''}
            ${electrificationWintersMarkup(area, chosenWinter)}${electrificationPeakMarkup(area, chosenWinter)}${missing}${electrificationCongestionMarkup(area, chosenWinter)}
        </section>`;
}

const electrificationWaitingLists = new Map();
function electrificationNeededMarkup(list) {
    if (!list) return '<p class="electrification-note">Capacity needed according to the grid operator: not in our data.</p>';
    if (list.needed == null || list.present == null) {
        return '<p class="electrification-note">Capacity needed according to the grid operator: not published.</p>';
    }
    return `<p class="${list.needed >= list.present ? 'electrification-warning' : 'electrification-note'}">Capacity needed according to the grid operator:
        ${electrificationNumber(list.needed)} MW, with ${electrificationNumber(list.present)} MW present (${escapeHtml(list.year)}). The needed capacity
        includes contracts that may not be fully used yet; it is not a measured load.</p>`;
}

// The same status as in view D, above everything of our own model.
function electrificationOperatorBadge(list) {
    const [tone, icon, text] = impactStatus(list);
    return `<span class="badge" data-tone="${tone}"><span aria-hidden="true">${icon}</span> ${text}</span>`;
}

function electrificationWaitingMarkup(list) {
    // Silence would read as "no waiting list".
    if (list?.mw == null) {
        return `<p class="electrification-note">The waiting list of this station is not in our data. There can be one.</p>`;
    }
    if (list.mw === 0) return '<p class="electrification-note">Waiting list for more electricity use: 0 MW.</p>';
    return `<p class="electrification-warning">Waiting list for more electricity use:
        ${electrificationNumber(list.mw, 1)} MW, ${electrificationCount(list.requests, 'request')} (${escapeHtml(list.year)}).
        Expected to be solved in ${escapeHtml(list.solved || 'an unknown year')} by the grid operator and
        ${escapeHtml(list.solvedTennet || 'an unknown year')} by TenneT. A small added peak, or needed capacity below the present
        capacity, does not mean that there is room for new connections.</p>`;
}

// The needed capacity and the waiting list come from the capacity map layer, so the card and the layer always agree.
// Undefined when loading failed; the next result tries again.
async function electrificationWaitingList(id) {
    if (!electrificationWaitingLists.has(id)) {
        electrificationWaitingLists.set(id, ElectrificationScenario.loadWaitingList(fetch, id));
    }
    try {
        return await electrificationWaitingLists.get(id);
    } catch (error) {
        console.warn('Waiting list failed to load:', error);
        electrificationWaitingLists.delete(id);
        return undefined;
    }
}

function showElectrificationWaitingLists() {
    document.querySelectorAll('[data-waiting-list]').forEach(async (box) => {
        const list = await electrificationWaitingList(box.dataset.waitingList);
        if (list !== undefined) {
            box.innerHTML = electrificationOperatorBadge(list) + electrificationNeededMarkup(list) + electrificationWaitingMarkup(list);
        } else {
            box.innerHTML = '<p class="electrification-note">The needed capacity and the waiting list of this station could not be loaded.</p>';
        }
    });
}

function electrificationChartChoices(result) {
    const choices = [];
    const weather = isElectrificationWinterOther(result) ? `, weather of ${result.winter.weather_year}` : '';
    result.supply_areas.forEach((area, index) => {
        if (!area.series) return;
        choices.push({ value: `daily:${index}`, label: `${area.supply_area_id}: highest modelled load per day${weather}` });
        choices.push({ value: `week:${index}`, label: `${area.supply_area_id}: modelled load, peak week${weather}` });
    });
    choices.push({ value: 'heat', label: `Heating per day (selected postcodes)${weather}` });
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
    // The enlarged chart covers the warning above the results.
    electrificationElement('dialog-warning').innerHTML = choice === 'heat' ? '' : electrificationLoadWarning(electrificationResult);
    const { winter, provenance } = electrificationResult;
    electrificationElement('chart-note').textContent = isElectrificationWinterOther(electrificationResult)
        ? `The heat demand has the weather of ${winter.weather_year}, placed by date on the calendar of ${provenance.load_year}.${
            choice === 'heat' ? '' : ` "Before" keeps the weather of ${provenance.load_year}.`}` : '';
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
                    // From zero, so a small change does not look large.
                    beginAtZero: true,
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
    electrificationElement('summary').innerHTML = electrificationLoadWarning(result) + electrificationHeatMarkup(result);
    const complete = hasElectrificationResult(result);
    electrificationElement('chart-card').hidden = !complete;
    electrificationElement('sources').hidden = !complete;
    electrificationElement('stations').innerHTML = complete
        ? electrificationLimitsMarkup(result) + result.supply_areas
            .map((area) => electrificationAreaMarkup(area, result.winter?.winter_id, result.view)).join('') : '';
    showElectrificationWaitingLists();
    electrificationElement('sources').innerHTML = `${synthetic}${station ? `Model year of the station load: ${escapeHtml(result.provenance.load_year)}.` : ''}
        Added load is before grid losses.${station}${limits}
        ${escapeHtml(electrificationSourceNote(result))}`;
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

let electrificationNeighbourhoods = null;
async function loadElectrificationNeighbourhoods() {
    if (!electrificationRegion.neighbourhoods || !electrificationMaxGroups) return [];
    electrificationNeighbourhoods ??= requestElectrificationNeighbourhoods();
    try {
        return await electrificationNeighbourhoods;
    } catch (error) {
        console.warn('Neighbourhoods failed to load:', error);
        electrificationNeighbourhoods = null;
        return [];
    }
}

async function requestElectrificationNeighbourhoods() {
    const response = await fetch(electrificationRegion.neighbourhoods);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()).neighbourhoods;
}

// View D: the policy, the policy it is compared with, and the figures of the grid operator. Null for an old input.
async function runElectrificationImpact(settings, input) {
    const own = [...electrificationSelection].map(ElectrificationScenario.normalizePostcode);
    const base = { ...settings, view: 'added_load', winter: electrificationWinters[0]?.id };
    const pinned = electrificationPinned;
    const parts = impactGroups(pinned ? [] : await loadElectrificationNeighbourhoods(), own);
    if (input !== electrificationInput) return null;
    const groups = parts.groups.length > 1 && parts.groups.length <= electrificationMaxGroups ? parts.groups : null;
    const result = await ElectrificationScenario.run(fetch, ElectrificationScenario.buildRequest(own, { ...base, groups }));
    // One after the other: the server runs only a few scenarios at the same time.
    const earlier = pinned && input === electrificationInput ? await ElectrificationScenario.run(
        fetch, ElectrificationScenario.buildRequest(own, { ...base, ...pinned })
    ) : null;
    const ids = result.supply_areas.map((area) => area.supply_area_id);
    const lists = new Map(await Promise.all(ids.map(async (id) => [id, await electrificationWaitingList(id)])));
    return input === electrificationInput ? { result, earlier, lists, parts } : null;
}

function renderElectrificationImpact({ result, earlier, lists, parts }) {
    hideElectrificationResult();
    const complete = hasElectrificationResult(result);
    const { summary, stations, sources } = complete ? impactMarkup(result, lists, parts, earlier)
        : { summary: electrificationHeatMarkup(result), stations: '', sources: '' };
    electrificationElement('summary').innerHTML = summary;
    electrificationElement('stations').innerHTML = stations;
    electrificationElement('sources').innerHTML = sources;
    electrificationElement('sources').hidden = !complete;
    electrificationElement('chart-card').hidden = true;
    electrificationElement('output').hidden = false;
    electrificationElement('output').dataset.state = 'current';
}

const electrificationSliders = () => ({
    fraction: Number(electrificationElement('fraction').value) / 100, cop: Number(electrificationElement('cop').value)
});

async function runElectrificationScenario() {
    clearTimeout(electrificationTimer);
    const input = electrificationInput;
    setElectrificationStatus('Calculating…', 'loading');
    try {
        if (electrificationView === 'impact') {
            const answer = await runElectrificationImpact(
                { ...electrificationSliders(), region: electrificationRegion.scenarioRegion }, input
            );
            if (!answer) return;
            setElectrificationStatus();
            renderElectrificationImpact(answer);
            return;
        }
        const body = ElectrificationScenario.buildRequest(electrificationSelection, {
            ...electrificationSliders(),
            view: electrificationView,
            region: electrificationRegion.scenarioRegion,
            winter: electrificationWinter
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
    electrificationElement('summary').addEventListener('click', (event) => {
        const button = event.target.closest('[data-impact-compare]');
        if (!button) return;
        electrificationPinned = button.dataset.impactCompare === 'start' ? electrificationSliders() : null;
        electrificationInputChanged();
    });
    electrificationElement('chart-select').addEventListener('change', renderElectrificationChart);
    document.querySelectorAll('[data-electrification-view]').forEach((button) => {
        button.addEventListener('click', () => {
            electrificationView = button.dataset.electrificationView;
            electrificationInputChanged();
        });
    });
    electrificationElement('winters').addEventListener('click', (event) => {
        const button = event.target.closest('[data-electrification-winter]');
        if (!button) return;
        electrificationWinter = button.dataset.electrificationWinter;
        electrificationInputChanged();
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
        electrificationWinters = ElectrificationScenario.allowedWinters(metadata, electrificationRegion.scenarioRegion);
        electrificationWinter = electrificationWinters[0]?.id ?? null;
        electrificationMaxGroups = ElectrificationScenario.maxGroups(metadata, electrificationRegion.scenarioRegion);
        showElectrificationWinters();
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
    // View D needs no more from the server than the added load of each winter.
    if (electrificationWinters.length) electrificationViews = [...electrificationViews, 'impact'];
    // Postcodes may have been picked while the metadata was loading.
    electrificationInputChanged();
}
