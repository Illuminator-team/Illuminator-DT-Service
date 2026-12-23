// The profile of one neighbourhood in the details panel. Loaded before script.js, which calls showEnergyProfile.
const PROFILE_COLORS = Object.freeze({ import: '#2a78d6', feedIn: '#eb6834', gas: '#008a17' });
const PROFILE_VIEWS = Object.freeze({ year: 'Whole year, per day', day: 'Average day', week: 'One week' });
const profileCache = new Map();
// The chosen view stays when another neighbourhood is clicked.
const profileChoice = { view: 'year', month: '2026-01', week: '2026-01-12' };
let profileCharts = [];
let profileRequest = 0;

const profileNumber = (value, digits = 0) => value.toLocaleString('nl-NL', { maximumFractionDigits: digits });
const profileDate = (day, options) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });

async function loadEnergyProfile(folder, code) {
    if (!profileCache.has(code)) {
        const response = await fetch(`${folder}${code}.bin.gz`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        // The files are gzip themselves, the server sends them as they are.
        const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
        profileCache.set(code, EnergyProfiles.decode(await new Response(stream).arrayBuffer()));
    }
    return profileCache.get(code);
}

function profilePoints(name, values) {
    if (profileChoice.view === 'day') return EnergyProfiles.averageDay(name, values, profileChoice.month);
    if (profileChoice.view === 'week') return EnergyProfiles.week(name, values, profileChoice.week);
    return EnergyProfiles.perDay(name, values);
}

function profileTick(label) {
    if (profileChoice.view === 'day') return label;
    return profileDate(label.slice(0, 10), profileChoice.view === 'week' ? { weekday: 'short', day: 'numeric' } : { month: 'short' });
}

function drawProfileChart(canvas, unit, series) {
    const { view } = profileChoice;
    const labels = series[0].points.map(({ x }) => x);
    // One label per month, per day or per three hours.
    const isTick = (i) => (view === 'year' ? labels[i].endsWith('-01')
        : view === 'week' ? labels[i].endsWith('00:00') : /^(00|06|12|18):00$/.test(labels[i]));
    const font = { size: 10 };
    profileCharts.push(new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels,
            datasets: series.map(({ label, color, points }) => ({
                label, data: points.map(({ y }) => y), borderColor: color, backgroundColor: color,
                borderWidth: view === 'week' ? 1.25 : 2, pointRadius: 0, pointHoverRadius: 4
            }))
        },
        options: {
            locale: 'nl-NL',
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            interaction: { mode: 'index', intersect: false },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        font, maxRotation: 0, autoSkip: false,
                        callback: (_, i) => (isTick(i) ? profileTick(labels[i]) : null)
                    }
                },
                y: {
                    beginAtZero: true, title: { display: true, text: unit, font },
                    grid: { color: '#eceef4' }, border: { display: false }, ticks: { font }
                }
            },
            plugins: {
                legend: { display: series.length > 1, position: 'top', align: 'start', labels: { boxWidth: 14, boxHeight: 2, font } },
                tooltip: {
                    callbacks: {
                        title: ([item]) => (view === 'day' ? item.label
                            : `${profileDate(item.label.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}${item.label.slice(10)}`),
                        label: ({ dataset, parsed }) => `${dataset.label}: ${profileNumber(parsed.y, 1)} ${unit}`
                    }
                }
            }
        }
    }));
}

function drawEnergyProfile(profile) {
    profileCharts.forEach((chart) => chart.destroy());
    profileCharts = [];
    const daily = profileChoice.view === 'year';
    const lines = (names) => names.filter(([name]) => profile[name])
        .map(([name, label]) => ({ label, color: PROFILE_COLORS[name], points: profilePoints(name, profile[name]) }));
    const power = lines([['import', 'Taken from the grid'], ['feedIn', 'Fed into the grid']]);
    const gas = lines([['gas', 'Gas']]);
    const charts = [['profile-power', daily ? 'kWh per day' : 'kW', power], ['profile-gas', daily ? 'm³ per day' : 'm³ per hour', gas]];
    charts.forEach(([id, unit, series]) => {
        const box = document.getElementById(id);
        if (!series.length) box.innerHTML = '<p class="electrification-note">Not available</p>';
        else drawProfileChart(box.querySelector('canvas'), unit, series);
    });
}

function fillProfilePeriods(profile) {
    const period = document.getElementById('profile-period');
    const { view } = profileChoice;
    document.getElementById('profile-period-bar').hidden = view === 'year';
    if (view === 'year') return;
    const key = view === 'day' ? 'month' : 'week';
    const options = view === 'day'
        ? EnergyProfiles.months().map((month) => [month, profileDate(`${month}-01`, { month: 'long', year: 'numeric' })])
        : EnergyProfiles.weeks().map((day) => [day, `Week from ${profileDate(day, { day: 'numeric', month: 'short', year: 'numeric' })}`]);
    period.innerHTML = options.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
    period.value = profileChoice[key];
    const update = () => {
        profileChoice[key] = period.value;
        document.getElementById('profile-previous').disabled = period.selectedIndex === 0;
        document.getElementById('profile-next').disabled = period.selectedIndex === options.length - 1;
        drawEnergyProfile(profile);
    };
    const step = (change) => { period.selectedIndex += change; update(); };
    period.onchange = update;
    document.getElementById('profile-previous').onclick = () => step(-1);
    document.getElementById('profile-next').onclick = () => step(1);
}

// Under the modelled electricity use of a neighbourhood: the figure of the grid operators, and a warning when
// the two differ by more than half.
async function showModelComparison(box, code, modelKwh, folder) {
    let totals;
    try {
        const response = await fetch(`${folder}index.json`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        totals = await response.json();
    } catch (e) {
        console.error('Profile totals load failed:', e);
        return;
    }
    const kwh = totals[code]?.import_kwh;
    const differs = EnergyProfiles.differsFromModel(modelKwh, kwh);
    if (differs === null || !box.isConnected) return;
    box.innerHTML = `${profileFigure('For comparison: grid operators, Nov 2025 to Oct 2026', `${profileNumber(kwh)} kWh/year`)}
        ${differs ? `<p class="electrification-warning">The model differs by more than half from the figure of the grid
            operators. Do not rely on it for this neighbourhood. Possible causes: the model estimates how the use of
            companies is spread, leaves it out in the villages of Graft-De Rijp, and describes 2023.</p>` : ''}`;
}

function profileFigure(label, value) {
    return `<div class="data-group"><div class="data-label">${label}</div><div class="data-value">${value}</div></div>`;
}

// `panel` is the element to fill, `totals` the yearly figures of index.json.
async function showEnergyProfile(panel, properties, totals, folder) {
    const request = ++profileRequest;
    const amount = (value, unit, factor) => (Number.isFinite(value) ? `${profileNumber(value / factor)} ${unit}` : 'Not available');
    panel.innerHTML = `
        <div class="pc6-header">${escapeHtml(properties.buurt_name)}</div>
        <div class="feature-identifier">${escapeHtml(properties.buurt_code)}</div>
        <div class="profile-figures">
            ${profileFigure('Electricity taken', amount(totals?.import_kwh, 'MWh/year', 1000))}
            ${profileFigure('Electricity fed in', amount(totals?.feed_in_kwh, 'MWh/year', 1000))}
            ${profileFigure('Gas', amount(totals?.gas_m3, 'thousand m³/year', 1000))}
            <div id="profile-peak"></div>
        </div>
        <div id="profile-body"><p class="electrification-note">Loading the profile…</p></div>
        <div class="pv-provenance">
            <strong>PROFILE, NOT A MEASUREMENT OF THE NEIGHBOURHOOD</strong><br>
            Large connections are measured. Small connections (homes and small businesses) are calculated from their
            standard yearly use and the average pattern of all small connections of the grid operator. The peak can
            therefore differ from the real one. Public lighting and pumps without a meter are not included. "Not
            available" means that the operators do not publish the value: there are too few connections or the value stands out. It does
            not mean that the use is low; it can be a large user. A few hours of gas
            are below zero in the source; they are shown unchanged.<br>
            ${Regions.hasLayer(region, 'consumption_areas')
        ? `The electricity can differ a lot from the layer "Modelled electricity use per area", which models 2023 and
            estimates how the use of companies is spread over the neighbourhoods.<br>` : ''}
            Electricity: November 2025 to October 2026, per quarter of an hour. Gas: October 2025 to September 2026, per hour.<br>
            Source: Energiegebiedsprofielen, gezamenlijke netbeheerders 2026, adapted. De gezamenlijke regionale
            netbeheerders behouden hun intellectuele eigendomsrechten (zoals het databankenrecht).
        </div>`;
    const body = document.getElementById('profile-body');
    if (!totals || Object.values(totals).every((value) => value === null)) {
        body.innerHTML = '<p class="electrification-note">No profile is published for this neighbourhood.</p>';
        return;
    }
    let profile;
    try {
        profile = await loadEnergyProfile(folder, properties.buurt_code);
    } catch (e) {
        console.error('Energy profile load failed:', e);
        if (request === profileRequest && body.isConnected) body.innerHTML = '<p class="electrification-note">The profile could not be loaded.</p>';
        return;
    }
    // Something else was clicked in the meantime.
    if (request !== profileRequest || !body.isConnected) return;
    if (profile.import) {
        const { value, day } = EnergyProfiles.peak('import', profile.import);
        document.getElementById('profile-peak').outerHTML = profileFigure('Highest electricity demand',
            `${profileNumber(value)} kW <small>${profileDate(day, { day: 'numeric', month: 'short', year: 'numeric' })}</small>`);
    }
    body.innerHTML = `
        <div class="chart-bar"><select id="profile-view" aria-label="View of the profile">${Object.entries(PROFILE_VIEWS)
            .map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></div>
        <div class="chart-bar" id="profile-period-bar">
            <button type="button" id="profile-previous" class="secondary-btn" aria-label="Previous period">‹</button>
            <select id="profile-period" aria-label="Period"></select>
            <button type="button" id="profile-next" class="secondary-btn" aria-label="Next period">›</button>
        </div>
        <div class="column-header">Electricity</div>
        <div id="profile-power" class="tool-chart"><canvas role="img" aria-label="Electricity profile of ${escapeHtml(properties.buurt_name)}"></canvas></div>
        <div class="column-header">Gas</div>
        <div id="profile-gas" class="tool-chart"><canvas role="img" aria-label="Gas profile of ${escapeHtml(properties.buurt_name)}"></canvas></div>`;
    const view = document.getElementById('profile-view');
    const update = () => {
        fillProfilePeriods(profile);
        if (profileChoice.view === 'year') drawEnergyProfile(profile);
        else document.getElementById('profile-period').onchange();
    };
    view.value = profileChoice.view;
    view.onchange = () => { profileChoice.view = view.value; update(); };
    update();
}
