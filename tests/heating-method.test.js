'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Heating = require('../policy-tool-frontend/heating-method.js');
const Regions = require('../policy-tool-frontend/regions.js');

test('the main method is the one of most homes, and missing figures stay missing', () => {
    assert.equal(Heating.mainMethod({ gas_boiler: 21, block_heating: 64, district_heating: null, electric: 16 }).id, 'block_heating');
    assert.equal(Heating.mainMethod({ gas_boiler: null, block_heating: null, district_heating: null, electric: null }), null);
    assert.equal(Heating.formatShare(0), '0%');
    assert.equal(Heating.formatShare(null), 'Not available');
});

for (const region of Object.values(Regions.REGIONS)) {
    test(`${region.title} has a heating figure or an empty value for every neighbourhood`, () => {
        const file = path.join(__dirname, '../policy-tool-frontend', region.heating);
        const { features } = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.ok(features.length > 50);
        for (const { properties } of features) {
            const shares = [...Heating.METHODS.map(({ id }) => properties[id]), properties.unknown];
            const total = shares.reduce((sum, value) => sum + (value ?? 0), 0);
            assert.ok(shares.every((v) => v === null) || (total >= 94 && total <= 104), `${properties.buurt_name}: ${total}`);
        }
    });
}
