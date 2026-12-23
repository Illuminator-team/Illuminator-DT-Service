'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Profiles = require('../policy-tool-frontend/energy-profiles.js');
const Regions = require('../policy-tool-frontend/regions.js');

const folder = (region) => path.join(__dirname, '../policy-tool-frontend', region.profiles);
const read = (file) => {
    const data = zlib.gunzipSync(fs.readFileSync(file));
    return Profiles.decode(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
};
const sum = (values) => values.reduce((a, b) => a + b, 0);

for (const region of Object.values(Regions.REGIONS)) {
    test(`${region.title}: the profiles add up to the yearly figures and missing values stay missing`, () => {
        const index = JSON.parse(fs.readFileSync(path.join(folder(region), 'index.json'), 'utf8'));
        assert.ok(Object.keys(index).length > 50);
        for (const [code, totals] of Object.entries(index)) {
            const file = path.join(folder(region), `${code}.bin.gz`);
            const expected = [totals.import_kwh, totals.feed_in_kwh, totals.gas_m3];
            if (expected.every((value) => value === null)) {
                assert.ok(!fs.existsSync(file), code);
                continue;
            }
            const profile = read(file);
            assert.deepEqual([profile.import, profile.feedIn, profile.gas].map((v) => v && sum(v)), expected, code);
        }
    });
}

test('days follow the Dutch clock, also when the clock changes', () => {
    const quarters = Profiles.perDay('import', Array(35040).fill(1));
    assert.equal(quarters.length, 365);
    assert.deepEqual([quarters[0].x, quarters.at(-1).x], ['2025-11-01', '2026-10-31']);
    assert.deepEqual(quarters.filter(({ y }) => y !== 96), [{ x: '2026-03-29', y: 92 }, { x: '2026-10-25', y: 100 }]);
    const hours = Profiles.perDay('gas', Array(8760).fill(1));
    // The first and last day are not complete in the source.
    assert.deepEqual([hours[0].x, hours.at(-1).x], ['2025-10-02', '2026-09-30']);
    assert.deepEqual(hours.filter(({ y }) => y !== 24), [{ x: '2025-10-26', y: 25 }, { x: '2026-03-29', y: 23 }]);
});

test('the average day and the week show power, not energy per quarter', () => {
    const values = Array(35040).fill(5);
    const day = Profiles.averageDay('import', values, '2026-01');
    assert.equal(day.length, 96);
    assert.deepEqual([day[0], day[95]], [{ x: '00:00', y: 20 }, { x: '23:45', y: 20 }]);
    const week = Profiles.week('import', values, '2026-01-12');
    assert.equal(week.length, 7 * 96);
    assert.deepEqual(week[1], { x: '2026-01-12 00:15', y: 20 });
    assert.equal(Profiles.week('gas', Array(8760).fill(5), '2026-01-12').length, 7 * 24);
    // Values land on the right moment.
    const one = Array(35040).fill(0);
    one[4 * 24] = 3;
    assert.deepEqual(Profiles.peak('import', one), { value: 12, day: '2025-11-02' });
});

test('every period that can be chosen is complete in both series', () => {
    for (const day of Profiles.weeks()) {
        assert.equal(new Date(`${day}T00:00:00Z`).getUTCDay(), 1);
        const hours = Profiles.week('gas', Array(8760).fill(1), day).length;
        assert.ok(hours === 168 || (day === '2026-03-23' && hours === 167), `${day}: ${hours}`);
    }
    assert.deepEqual([Profiles.months()[0], Profiles.months().at(-1)], ['2025-11', '2026-09']);
});

test('the colour follows the use and is grey without a value', () => {
    assert.equal(Profiles.classColor(null), Profiles.NO_DATA_COLOR);
    assert.equal(Profiles.classColor(999999), Profiles.CLASSES[0][1]);
    assert.equal(Profiles.classColor(1000000), Profiles.CLASSES[1][1]);
});

test('a model figure that differs by more than half from the profile gets a warning', () => {
    assert.equal(Profiles.differsFromModel(44, 15), true);
    assert.equal(Profiles.differsFromModel(5.7, 15.8), true);
    assert.equal(Profiles.differsFromModel(24, 20.7), false);
    assert.equal(Profiles.differsFromModel(1.7, 0), true);
    assert.equal(Profiles.differsFromModel(0, 0), false);
    assert.equal(Profiles.differsFromModel(5, null), null);
    assert.equal(Profiles.differsFromModel(NaN, 5), null);
});
