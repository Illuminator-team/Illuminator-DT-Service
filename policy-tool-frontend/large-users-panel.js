// The map layer and the details of large use and large generation. Loaded before script.js.
const LARGE_EDITION = `Capacity map of Netbeheer Nederland, edition of 23 December 2026. The electricity grid layer uses the same map; the
    scenario still uses the edition of 20 September 2026. The largest difference: nearly all of Boekelermeer-Zuid and most of Boekelermeer-Noord now belong to OS HEILOO 10-1i,
    before to the stations of Oudorp.`;
// What the figures of a neighbourhood do not show.
const LARGE_NOTES = Object.freeze({
    BU03610308: `The gas storage of TAQA has a plant in the Boekelermeer. It is connected directly to the national 150 kV grid of
        TenneT, by a cable from station Oterleek (confirmed in the zoning plan of 2016). Its use is therefore not expected in
        these figures.`,
    BU03610309: `Nearly all feed-in here very probably comes from the waste and bioenergy plant of HVC. It is not known to which
        station that plant is connected, so it is not in the figure of a station but under "Station unknown".`
});
let largeView = 'use';

const largeRow = (label, value) => `<div class="data-group"><div class="data-label">${label}</div><div class="data-value">${value}</div></div>`;

function createLargeUsersLayer(borders, { neighbourhoods, sites }) {
    const areas = L.geoJSON(borders, {
        style: ({ properties }) => {
            const kwh = neighbourhoods[properties.buurt_code]?.[LargeUsers.VIEWS[largeView].field];
            return {
                fillColor: LargeUsers.color(kwh), weight: 1, color: kwh === 0 ? '#aeb6c4' : '#fff', opacity: 1,
                fillOpacity: Number.isFinite(kwh) && kwh > 0 ? 0.75 : 0.45
            };
        },
        onEachFeature: ({ properties }, layer) => {
            layer.bindTooltip(escapeHtml(properties.buurt_name), { sticky: true });
            layer.on({
                mouseover: (e) => e.target.setStyle({ weight: 2, color: '#2f3640' }),
                mouseout: (e) => areas.resetStyle(e.target),
                click: () => showLargeNeighbourhood(properties, neighbourhoods[properties.buurt_code])
            });
        }
    });
    const points = sites.map((site) => L.circleMarker([site.lat, site.lon], {
        radius: 6, weight: 1.5, color: '#fff', fillColor: LargeUsers.SITE_COLORS[site.kind], fillOpacity: 1
    }).bindTooltip(escapeHtml(site.name)).on('click', () => showLargeSite(site)));
    const group = L.featureGroup([areas, ...points]);
    group.refresh = () => {
        areas.setStyle(areas.options.style);
        showLargePerStation(neighbourhoods);
    };
    showLargePerStation(neighbourhoods);
    return group;
}

function showLargePerStation(neighbourhoods) {
    const { rows, undecided, missing } = LargeUsers.perStation(neighbourhoods, LargeUsers.VIEWS[largeView].field);
    const line = (label, kwh) => `<tr><th scope="row">${label}</th><td>${LargeUsers.rounded(kwh)}</td></tr>`;
    document.getElementById('large-stations').innerHTML = `
        <table class="electrification-table"><caption>${largeView === 'use' ? 'Large use' : 'Large feed-in'} in
            ${escapeHtml(region.title)} per likely station, MWh/year</caption>
            ${rows.map(([name, kwh]) => line(escapeHtml(name), kwh)).join('')}${line('Station unknown', undecided)}</table>
        <p class="electrification-note">The points on the map do not follow this choice. Only neighbourhoods of ${escapeHtml(region.title)}, so not the whole station.
            Likely from the postcodes, not confirmed. ${missing} neighbourhood${missing === 1 ? ' has' : 's have'} no published figure.</p>`;
}

function showLargeNeighbourhood(properties, data) {
    const { areas, total, unknown, likely, tooFew } = LargeUsers.stations(data.postcodes);
    const count = (value) => value.toLocaleString('nl-NL');
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(properties.buurt_name)}</div>
        <div class="feature-identifier">${escapeHtml(properties.buurt_code)}</div>
        ${largeRow('Large use', LargeUsers.amount(data.large_use_kwh))}
        ${largeRow('Large feed-in', LargeUsers.amount(data.large_feed_in_kwh))}
        ${LARGE_NOTES[properties.buurt_code] ? `<p class="electrification-warning">${LARGE_NOTES[properties.buurt_code]}</p>` : ''}
        <div class="column-header">Station</div>
        ${largeRow('Likely station for this neighbourhood', likely ? `${escapeHtml(likely)} <small>from the postcodes, not confirmed</small>`
        : `Unknown <small>${tooFew ? 'too few postcodes to say' : 'the neighbourhood is divided over stations'}</small>`)}
        ${areas.map(([name, postcodes]) => largeRow(escapeHtml(name), `${count(postcodes)} of ${count(total)} postcodes`)).join('')}
        ${unknown ? largeRow('No station on the capacity map', `${count(unknown)} of ${count(total)} postcodes`) : ''}
        <div class="pv-provenance">
            <strong>CALCULATED, NOT MEASURED PER CUSTOMER</strong><br>
            Large means a connection above 3 x 80 ampere: companies, institutions, solar parks and large solar roofs. The
            figure is the electricity of all connections in the neighbourhood minus that of the small connections (homes
            and small businesses). "Little or none" means that the rest is too small to tell apart from an error of this
            method. "Not available" means that the grid operators do not publish the total: it can be a large user.<br>
            The station follows from the postcodes on the capacity map. A large connection can go to another station or
            directly to a higher voltage. Only the grid operator can confirm it. ${LARGE_EDITION}<br>
            All connections: November 2025 to October 2026. Small connections: standard annual use on 1 January 2026.<br>
            Sources: Energiegebiedsprofielen, gezamenlijke netbeheerders 2026, adapted (De gezamenlijke regionale
            netbeheerders behouden hun intellectuele eigendomsrechten, zoals het databankenrecht); Liander open data of
            small connections, 2026; CBS; capacity map.
        </div>`;
}

function showLargeSite(site) {
    openFeaturePanel().innerHTML = `
        <div class="pc6-header">${escapeHtml(site.name)}</div>
        ${largeRow('Type', site.kind === 'use' ? 'Large user' : 'Large generation')}
        ${largeRow('What it is', escapeHtml(site.what))}
        ${largeRow('Power', escapeHtml(site.power))}
        ${largeRow('Station', site.station ? escapeHtml(site.station) : 'Unknown')}
        ${largeRow('How sure is the station', site.station ? 'Likely, from the postcode. Not confirmed'
        : 'Not on the capacity map. A plant of this size may be connected directly to a higher voltage')}
        <div class="pv-provenance">
            <strong>NOT A COMPLETE LIST</strong><br>
            Grid operators do not publish who their large customers are. The points are places found in public sources, so
            a neighbourhood without points can still have large users.<br>
            Source: ${escapeHtml(site.source)}. <br>Station: ${LARGE_EDITION}
        </div>`;
}

function largeUsersLegend() {
    const number = (mwh) => mwh.toLocaleString('nl-NL');
    const row = (background, label) => `<i style="background:${background}${background === LargeUsers.NONE_COLOR
        ? ';box-shadow:inset 0 0 0 1px #6b7487' : Object.values(LargeUsers.SITE_COLORS).includes(background) ? ';opacity:1;border-radius:50%' : ''}"></i> ${label}<br>`;
    return `<div class="legend-title">${LargeUsers.VIEWS[largeView].title}</div>`
        + row(LargeUsers.NONE_COLOR, 'Little or none')
        + LargeUsers.CLASSES.map(([limit, background], i, all) => row(background, limit === Infinity
            ? `${number(all[i - 1][0])} or more` : i ? `${number(all[i - 1][0])} to ${number(limit)}` : `Less than ${number(limit)}`)).join('')
        + row(LargeUsers.NO_DATA_COLOR, 'Not available')
        + row(LargeUsers.SITE_COLORS.use, 'Known large user')
        + row(LargeUsers.SITE_COLORS.generation, 'Known large generation');
}
