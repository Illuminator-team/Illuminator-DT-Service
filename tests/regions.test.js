const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FRONTEND = path.join(__dirname, '..', 'policy-tool-frontend');
const Regions = require(path.join(FRONTEND, 'regions.js'));
const mapData = require(path.join(FRONTEND, 'map-data.js'));
const scenario = require(path.join(FRONTEND, 'electrification-scenario.js'));

const read = (name) => JSON.parse(fs.readFileSync(path.join(FRONTEND, name), 'utf8'));

test('the address chooses the region, and every other address is Alkmaar', () => {
    for (const address of ['/Delft/', '/delft/', '/DELFT', '/delft/index.html']) {
        assert.equal(Regions.current(address).id, 'delft', address);
    }
    for (const address of ['/dashboard/', '/', '', '/delftware/', '/dashboard/delft']) {
        assert.equal(Regions.current(address).id, 'alkmaar', address);
    }
});

test('Alkmaar has every layer and Delft only its own', () => {
    assert.ok(Regions.hasLayer(Regions.REGIONS.alkmaar, 'grid_network'));
    assert.ok(Regions.hasLayer(Regions.REGIONS.delft, 'gas'));
    assert.ok(!Regions.hasLayer(Regions.REGIONS.delft, 'grid_network'));
});

test('a region reads its own postcode layer and its own fallback', async () => {
    const calls = [];
    const fetchImpl = async (url) => {
        calls.push(url);
        const ok = !url.startsWith('/geoserver');
        return { ok, status: ok ? 200 : 503, json: async () => read('data/delft_energy_map.geojson') };
    };
    const result = await mapData.loadPc6FeatureCollection(fetchImpl, Regions.REGIONS.delft.pc6);
    assert.equal(result.source, 'static_geojson');
    assert.match(calls[0], /typeNames=delft_pc6_energy&/);
    assert.equal(calls[1], 'data/delft_energy_map.geojson');
});

test('the scenario request names the region only for Delft', () => {
    const options = { fraction: 0.5, cop: 3, view: 'added_load' };
    assert.equal(scenario.buildRequest(['2624AA'], { ...options, region: 'delft' }).region, 'delft');
    assert.ok(!('region' in scenario.buildRequest(['1811AB'], options)));
});

test('the views follow the region in the metadata', () => {
    const metadata = { electrification_scenario: {
        status: 'available', most_detailed_view: 'full',
        regions: { delft: { status: 'available', most_detailed_view: 'added_load' } }
    } };
    assert.deepEqual(scenario.allowedViews(metadata), ['added_load', 'metrics', 'full']);
    assert.deepEqual(scenario.allowedViews(metadata, 'delft'), ['added_load']);
    // An older service without regions must not answer for Delft.
    assert.deepEqual(scenario.allowedViews(
        { electrification_scenario: { status: 'available', most_detailed_view: 'full' } }, 'delft'
    ), []);
});

test('every Delft group holds postcodes of the map, and the station groups hold all of them once', () => {
    const onMap = read('data/delft_energy_map.geojson').features.map((f) => f.properties.postcode6);
    const { groups } = read('data/delft_groups.json');
    assert.deepEqual(groups.map((group) => group.name), ['Voorhof', 'Buitenhof', 'Delft 3', 'Delft 6', 'Delft 7']);
    groups.forEach(({ postcodes }) => postcodes.forEach((pc) => assert.ok(onMap.includes(pc), pc)));
    const stations = groups.slice(2).flatMap((group) => group.postcodes);
    assert.deepEqual(stations.sort(), onMap.sort());
});

test('every region names the source and the date of its energy figures', () => {
    for (const region of Object.values(Regions.REGIONS)) {
        assert.match(region.energyYear, /20\d\d$/, region.id);
        assert.ok(region.energySource, region.id);
    }
});

test('the notes, the map marks and the scenario package of Alkmaar belong to the same data', () => {
    const { energyPackage, energyRows, energyYear } = Regions.REGIONS.alkmaar;
    const rows = read(energyRows);
    const compose = fs.readFileSync(path.join(__dirname, '..', 'docker-compose.yml'), 'utf8');
    assert.equal(rows.package_version, energyPackage);
    assert.equal(compose.match(/SCENARIO_PACKAGE_DIR: \S+\/(\S+)/)[1], energyPackage);
    assert.equal(rows.as_of, '2026-01-01');
    assert.equal(energyYear, '1 January 2026');
    const { layers } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'layer-publisher', 'layer-manifest.json'), 'utf8'));
    const layer = layers.find(({ local_id: id }) => id === 'layer:policy-tool:pc6-energy');
    assert.equal(layer.model_version, energyPackage);
    assert.equal(layer.origin.period, energyYear);
    const gas = new Map(read('data/alkmaar_energy_map.geojson').features.map(({ properties: p }) => [p.postcode6, p.p6_gasm3_2023]));
    for (const [pc, { gas: mark }] of Object.entries(rows.postcodes)) {
        if (mark && gas.has(pc)) assert.ok(gas.get(pc) > 0, pc);
    }
});

test('the CBS neighbourhoods hold each postcode once, with the names of the heating layer', () => {
    for (const region of Object.values(Regions.REGIONS)) {
        const { neighbourhoods } = read(region.neighbourhoods);
        const all = neighbourhoods.flatMap((item) => item.postcodes);
        assert.equal(new Set(all).size, all.length);
        const names = new Map(read(region.heating).features.map(({ properties: p }) => [p.buurt_code, p.buurt_name]));
        neighbourhoods.forEach(({ id, name }) => assert.equal(names.get(id), name, id));
        const onMap = read(region.pc6?.fallback || 'data/alkmaar_energy_map.geojson').features.map((f) => f.properties.postcode6);
        const missing = onMap.filter((pc) => !new Set(all).has(pc.replace(' ', '')));
        assert.deepEqual(missing, region.id === 'alkmaar' ? ['1813BN', '1822KM'] : []);
    }
});
