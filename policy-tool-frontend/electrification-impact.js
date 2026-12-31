// View D: what the policy adds, next to the published figures of the grid operator. It uses no modelled station load.
// Loaded before electrification-panel.js, whose helpers it uses when a result is shown.
const IMPACT_SCALES_MW = Object.freeze([0.5, 1, 2, 5, 10, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500]);
const IMPACT_NEIGHBOURHOODS = 8;

const impactCapacity = (mw) => `${electrificationNumber(mw, Number.isInteger(mw) ? 0 : 1)} MW`;

// One unit everywhere: 830 kW below 1,9 MW is easily read as the larger one.
function impactMegawatts(kw) {
    if (!(kw > 0)) return '0 MW';
    if (kw < 100) return 'less than 0,1 MW';
    return `${electrificationNumber(kw / 1000, Math.round(kw) >= 1000 ? 1 : 2)} MW`;
}

// The value as it is shown, so that a difference agrees with the two figures above it.
function impactShown(kw) {
    if (kw < 100) return kw;
    const steps = Math.round(kw) >= 1000 ? 100 : 10;
    return Math.round(kw / steps) * steps;
}

// The coldest winter first.
const impactWinters = (item) => [...item.winters].reverse();
const impactPeak = (item) => impactWinters(item)[0].added_peak_kw;

function impactScale(areas, lists) {
    const highest = Math.max(...areas.map((area) => impactPeak(area) / 1000), ...lists
        .flatMap((list) => (list ? [list.present, list.needed, list.mw] : [])).map((mw) => mw ?? 0));
    return IMPACT_SCALES_MW.find((mw) => mw >= highest) ?? Math.ceil(highest);
}

function impactBar(label, mw, text, kind, scale) {
    const width = mw > 0 ? Math.max(0.6, 100 * mw / scale) : 0;
    return `<span>${label}</span><div class="impact-track">${width
        ? `<i data-kind="${kind}" style="width:${width.toFixed(2)}%"></i>` : ''}</div><strong>${text}</strong>`;
}

const impactMissing = (label, text) => `<span>${label}</span><em>${text}</em>`;

// Only from the figures of the grid operator, never from our model. `list` is undefined when it could not be loaded.
function impactStatus(list) {
    if (list === undefined) return ['neutral', '?', 'Figures of the grid operator could not be loaded'];
    if (list?.present != null && list.needed != null && list.needed >= list.present) {
        return ['critical', '▲', "No capacity left in the grid operator's figures"];
    }
    if (list?.mw > 0) return ['warning', '◆', 'New requests go on a waiting list'];
    if (list?.mw === 0) return ['neutral', '●', 'No waiting list in the figures of the grid operator'];
    return ['neutral', '?', 'No figures of the grid operator in our data'];
}

function impactOperatorMarkup(list, scale) {
    const unknown = list === undefined ? 'Could not be loaded' : list ? 'Not published' : 'Not in our data';
    const capacity = (label, mw, kind) => (mw == null
        ? impactMissing(label, unknown) : impactBar(label, mw, impactCapacity(mw), kind, scale));
    // Silence would read as "no waiting list".
    const waiting = list?.mw == null
        ? impactMissing('Waiting list', `${list === undefined ? unknown : 'Not in our data'}. There can be one.`)
        : impactBar(`Waiting list<small>${electrificationCount(list.requests, 'request')}</small>`, list.mw,
            `${electrificationNumber(list.mw, 1)} MW`, 'queue', scale);
    const notes = [
        list?.present != null && list.needed < list.present
            ? 'Needed capacity below the present capacity does not mean that there is room.' : '',
        list?.mw > 0 ? `Expected to be solved in ${escapeHtml(list.solved || 'an unknown year')} by the grid operator and
            ${escapeHtml(list.solvedTennet || 'an unknown year')} by TenneT.` : ''
    ].filter(Boolean).join(' ');
    return `<h5>Grid operator${list ? `, ${escapeHtml(list.year)}` : ''}</h5>
        <div class="impact-bars">${capacity('Present capacity', list?.present, 'present')}${
    capacity('Needed capacity', list?.needed, 'needed')}${waiting}</div>
        ${notes ? `<p class="electrification-note">${notes}</p>` : ''}`;
}

function impactPolicyBars(area, scale) {
    return `<div class="impact-bars">${impactWinters(area).map((winter, index) => impactBar(
        escapeHtml(electrificationWinterName(winter.winter_id, winter.weather_year)), winter.added_peak_kw / 1000,
        impactMegawatts(winter.added_peak_kw), index ? 'policy-other' : 'policy', scale
    )).join('')}</div>`;
}

const impactShare = (result) => `${electrificationNumber(100 * result.electrified_fraction)}% heat pumps`;

// `earlier` is the same station in policy 1, when two policies are compared.
function impactStationMarkup(area, list, scale, result, earlier = null, earlierResult = null) {
    const [tone, icon, status] = impactStatus(list);
    const title = escapeHtml(electrificationRegion.title || 'this region');
    const total = electrificationRegion.areaPostcodes?.[area.supply_area_id];
    const note = electrificationRegion.stationNotes?.[area.supply_area_id]?.always;
    const selected = `<span class="impact-selected">${electrificationNumber(area.postcodes_included)} of
        ${electrificationNumber(area.postcodes_in_area)} postcodes in ${title} selected</span>`;
    const coldest = impactWinters(area)[0];
    const share = list?.present > 0 ? 100 * impactPeak(area) / 1000 / list.present : 0;
    const winterName = escapeHtml(electrificationWinterName(coldest.winter_id, coldest.weather_year).toLowerCase());
    const difference = earlier ? impactShown(impactPeak(area)) - impactShown(impactPeak(earlier)) : 0;
    const policy = earlier ? `
        <h5>Policy 1 adds at its peak: ${impactShare(earlierResult)}, COP ${electrificationNumber(earlierResult.cop, 1)}${selected}</h5>
        ${impactPolicyBars(earlier, scale)}
        <h5>Policy 2 adds at its peak: ${impactShare(result)}, COP ${electrificationNumber(result.cop, 1)}</h5>
        ${impactPolicyBars(area, scale)}
        <p class="impact-difference">${difference === 0 ? `No difference in the ${winterName}.`
        : `Policy 2 adds ${impactMegawatts(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} in the ${winterName}.`}</p>`
        : `<h5>What your policy adds at its peak${selected}</h5>${impactPolicyBars(area, scale)}`;
    const notes = [
        total > area.postcodes_in_area ? `The whole supply area has ${electrificationNumber(total)} postcodes; new heat pumps
            in other municipalities are not included.` : '',
        share > 0 && !earlier ? `In the ${winterName} the added peak is ${share < 1 ? 'less than 1' : electrificationNumber(share)}%
            of the present capacity.` : ''
    ].filter(Boolean).join(' ');
    return `
        <section class="station">
            <header><h4>${escapeHtml(area.supply_area_id)}</h4><span class="badge" data-tone="${tone}"><span
                aria-hidden="true">${icon}</span> ${status}</span></header>
            ${note ? `<p class="electrification-warning">${escapeHtml(note)}</p>` : ''}
            ${impactOperatorMarkup(list, scale)}${policy}
            ${notes ? `<p class="electrification-note">${notes}</p>` : ''}
        </section>`;
}

function impactPolicyLine(result) {
    const { winter, provenance } = result;
    const cold = winter?.cop_year == null ? '' : ` in ${escapeHtml(provenance.load_year)}; in the weather of
        ${escapeHtml(winter.weather_year)} ${electrificationNumber(winter.cop_year, 1)} on average and
        ${electrificationNumber(winter.cop_at_peak, 1)} at the peak (${electrificationNumber(winter.outdoor_c_at_peak)} °C)`;
    return `${impactShare(result)}, COP ${electrificationNumber(result.cop, 1)}${cold}`;
}

function impactPolicyMarkup(result, earlier) {
    const unchanged = earlier && earlier.electrified_fraction === result.electrified_fraction && earlier.cop === result.cop;
    return `
        <div class="card impact-policy">
            <div>${earlier ? `<b>Policy 1:</b> ${impactPolicyLine(earlier)}<br><b>Policy 2:</b> ${impactPolicyLine(result)}`
        : `<b>Your policy:</b> ${impactPolicyLine(result)}`}
                ${unchanged ? '<p class="electrification-warning">Move the sliders above to change policy 2. Policy 1 stays as it is.</p>' : ''}</div>
            <button type="button" class="secondary-btn" data-impact-compare="${earlier ? 'stop' : 'start'}">${earlier
        ? 'Stop comparing' : 'Compare with another policy'}</button>
        </div>`;
}

function impactReadingMarkup(lists) {
    const published = lists.some((list) => list?.needed != null);
    const points = [
        published ? `The needed capacity is the grid operator's own estimate. It includes approved contracts and expected
            growth, such as heat pumps, so part of your policy can already be in it.`
            : `We have no capacity figures of the grid operator for these stations, so this page cannot show how full they are.`,
        published ? 'The status of a station compares its needed with its present capacity, both rounded to whole MW.' : '',
        `The peak of your policy can fall at another moment than the peak of the station. This page does not predict
            overload.`,
        electrificationRegion.impactNote ? `<b>${escapeHtml(electrificationRegion.impactNote)}</b>` : '',
        'The real peak can be higher: electric backup heating is not included. Added load is before grid losses.',
        'Transformers and cables in the neighbourhoods are not assessed; they can be full earlier than the station.'
    ].filter(Boolean);
    return `<div class="card impact-reading"><h4>Read the bars side by side, do not add them up</h4>
        <ul>${points.map((point) => `<li>${point}</li>`).join('')}</ul></div>`;
}

// The selection per neighbourhood of CBS, for the request; and the postcodes that the list does not have.
function impactGroups(neighbourhoods, postcodes) {
    const selected = new Set(postcodes);
    const groups = neighbourhoods.map(({ id, name, postcodes: own }) => ({
        id, name, postcodes: own.filter((postcode) => selected.delete(postcode))
    })).filter((group) => group.postcodes.length);
    return { groups, unknown: [...selected].sort() };
}

// One neighbourhood. Without data there is no figure: a zero would say that heat pumps cost the grid nothing there.
function impactNeighbourhoodRow(row, scale) {
    const { postcodes_with_gas_data: known, selected } = row;
    const notes = [
        escapeHtml(row.supply_area_ids.join(', ')),
        known && known < selected ? `${known} of ${selected} postcodes with data` : '',
        known && !(row.peak > 0) ? 'no gas use in the data' : ''
    ].filter(Boolean).map((note) => `<small>${note}</small>`).join('');
    const label = `${escapeHtml(row.name)}${notes}`;
    return known ? impactBar(label, row.peak / 1000, impactMegawatts(row.peak), 'policy', scale)
        : impactMissing(label, 'No gas data');
}

function impactNeighbourhoodsMarkup(result, { groups, unknown }) {
    if (!result.groups || !(result.electrified_fraction > 0)) return '';
    const own = new Map(groups.map((group) => [group.id, group]));
    const rows = result.groups.map((group) => ({
        ...group, peak: impactPeak(group), name: own.get(group.group_id).name, selected: own.get(group.group_id).postcodes.length
    })).sort((a, b) => (b.postcodes_with_gas_data > 0) - (a.postcodes_with_gas_data > 0) || b.peak - a.peak);
    if (rows.length < 2 || !(rows[0].peak > 0)) return '';
    const { winter_id: id, weather_year: year } = impactWinters(rows[0])[0];
    const list = (part) => `<div class="impact-bars" data-list="neighbourhoods">${part
        .map((row) => impactNeighbourhoodRow(row, rows[0].peak / 1000)).join('')}</div>`;
    const rest = rows.slice(IMPACT_NEIGHBOURHOODS);
    const empty = rest.filter((row) => !row.postcodes_with_gas_data).length;
    const noStation = result.excluded.some(({ reason }) => reason === 'no_published_supply_area');
    return `
        <div class="card">
            <h4>Which neighbourhoods add most</h4>
            <p class="electrification-note">Added peak in the ${escapeHtml(electrificationWinterName(id, year).toLowerCase())}, only the selected
                postcodes. Neighbourhoods can peak at different moments, so they do not have to add up to the station.
                This list has its own scale.${noStation ? ' Postcodes without a known station count here, but not for a station.' : ''}${unknown.length ? ` Not in the list of CBS: ${escapeHtml(unknown.slice(0, 12).join(', '))}${
        unknown.length > 12 ? ` and ${unknown.length - 12} more` : ''}.` : ''}</p>
            ${list(rows.slice(0, IMPACT_NEIGHBOURHOODS))}
            ${rest.length ? `<details class="more"><summary>${electrificationCount(rest.length, 'more neighbourhood')}${empty ? `, ${empty} without gas data` : ''}</summary>${list(rest)}</details>` : ''}
        </div>`;
}

// `lists` has the figures of the grid operator per station: null when it is not in our data, undefined when loading failed.
function impactMarkup(result, lists, neighbourhoods, earlier = null) {
    const areas = [...result.supply_areas].sort((a, b) => impactPeak(b) - impactPeak(a));
    const known = areas.map((area) => lists.get(area.supply_area_id));
    const before = new Map((earlier?.supply_areas || []).map((area) => [area.supply_area_id, area]));
    const scale = impactScale([...areas, ...before.values()], known);
    return {
        summary: `${electrificationMissingMarkup(result)}${impactPolicyMarkup(result, earlier)}${impactReadingMarkup(known)}${electrificationDataNotes(result)}`,
        stations: `${areas.length ? `<p class="electrification-note">All stations use the same scale: a full bar is
            ${electrificationNumber(scale, scale < 1 ? 1 : 0)} MW.</p>` : ''}${areas.map((area, index) => impactStationMarkup(
        area, known[index], scale, result, before.get(area.supply_area_id), earlier)).join('')}${
    earlier ? '' : impactNeighbourhoodsMarkup(result, neighbourhoods)}`,
        sources: `${result.provenance.synthetic ? 'INVENTED TEST DATA. ' : ''}${known.some(Boolean)
            ? 'Grid operator: Netbeheer Nederland capacity map. ' : ''}Policy: our model, in the weather of ${
            electrificationWinters.map(({ year }) => escapeHtml(year)).join(' and ')}. ${
            result.groups ? 'Neighbourhoods: CBS 2026. ' : ''}${escapeHtml(electrificationSourceNote(result))}`
    };
}
