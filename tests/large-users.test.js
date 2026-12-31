'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Large = require('../policy-tool-frontend/large-users.js');
const Regions = require('../policy-tool-frontend/regions.js');

const read = (file) => JSON.parse(fs.readFileSync(path.join(__dirname, '../policy-tool-frontend', file), 'utf8'));

test('little or none and not available are different', () => {
    assert.equal(Large.amount(0), 'Little or none');
    assert.equal(Large.amount(null), 'Not available');
    assert.equal(Large.amount(34876543), 'About 34.900 MWh/year');
    assert.equal(new Set([Large.color(0), Large.color(null), Large.color(500000)]).size, 3);
});

test('a station is only likely when it has nearly all postcodes', () => {
    assert.equal(Large.stations({ A: 21, B: 1 }).likely, 'A');
    assert.equal(Large.stations({ A: 6, B: 4, '': 1 }).likely, null);
    assert.equal(Large.stations({ '': 3 }).likely, null);
    assert.equal(Large.stations({ '': 3 }).unknown, 3);
    assert.equal(Large.stations({ A: 4 }).likely, null);
});

test('the sum per station leaves out what cannot be given to one station', () => {
    const result = Large.perStation({
        a: { x: 5, postcodes: { A: 10 } }, b: { x: 3, postcodes: { A: 5, B: 5 } }, c: { x: null, postcodes: { B: 4 } }
    }, 'x');
    assert.deepEqual(result, { rows: [['A', 5]], undecided: 3, missing: 1 });
});

test('the Alkmaar file fits the neighbourhoods and the energy profiles', () => {
    const { alkmaar } = Regions.REGIONS;
    const { neighbourhoods, sites } = read(alkmaar.largeUsers);
    const totals = read(`${alkmaar.profiles}index.json`);
    const codes = read(alkmaar.heating).features.map(({ properties }) => properties.buurt_code).sort();
    assert.deepEqual(Object.keys(neighbourhoods).sort(), codes);
    for (const [code, data] of Object.entries(neighbourhoods)) {
        for (const [large, all] of [['large_use_kwh', 'import_kwh'], ['large_feed_in_kwh', 'feed_in_kwh']]) {
            if (totals[code][all] === null) assert.equal(data[large], null, code);
            else assert.ok(data[large] >= 0 && data[large] <= totals[code][all], `${code} ${large}`);
        }
    }
    // The neighbourhood with the most large use, and its points, belong to one station.
    const boekelermeer = Large.stations(neighbourhoods.BU03610308.postcodes).likely;
    assert.equal(boekelermeer, 'OS HEILOO 10-1i');
    assert.deepEqual([...new Set(sites.filter(({ postcode }) => ['1812RC', '1812RN', '1812LV'].includes(postcode))
        .map(({ station }) => station))], [boekelermeer]);
    for (const site of sites) {
        assert.ok(Large.SITE_COLORS[site.kind] && site.source && site.lat > 52.5 && site.lat < 52.75, site.name);
        assert.match(site.postcode, /^\d{4}[A-Z]{2}$/);
    }
});
