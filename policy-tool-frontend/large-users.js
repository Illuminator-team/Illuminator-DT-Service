(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.LargeUsers = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Large use and large feed-in per neighbourhood; scripts/region-data/make_large_users.py makes the file.
    const VIEWS = Object.freeze({
        use: Object.freeze({ field: 'large_use_kwh', title: 'LARGE USE (MWh/YEAR)' }),
        feedIn: Object.freeze({ field: 'large_feed_in_kwh', title: 'LARGE FEED-IN (MWh/YEAR)' })
    });
    // MWh per year: upper limit of each class.
    const CLASSES = Object.freeze([
        [1000, '#cde2fb'], [2500, '#9ec5f4'], [5000, '#5598e7'], [10000, '#256abf'], [Infinity, '#0d366b']
    ].map(Object.freeze));
    const NONE_COLOR = '#f7f8fa';
    const NO_DATA_COLOR = '#c3c8d2';
    const SITE_COLORS = Object.freeze({ use: '#8a1c7c', generation: '#ec6842' });
    // A station counts as likely when at least this share of the postcodes belongs to it, and not on a few postcodes.
    const LIKELY_SHARE = 0.9;
    const LEAST_POSTCODES = 5;

    function color(kwh) {
        if (!Number.isFinite(kwh)) return NO_DATA_COLOR;
        if (kwh === 0) return NONE_COLOR;
        return CLASSES.find(([limit]) => kwh / 1000 < limit)[1];
    }

    // In MWh, rounded to 100: the method is not more precise than that.
    function rounded(kwh) {
        return (Math.round(kwh / 100000) * 100).toLocaleString('nl-NL');
    }

    function amount(kwh) {
        if (!Number.isFinite(kwh)) return 'Not available';
        if (kwh === 0) return 'Little or none';
        return `About ${rounded(kwh)} MWh/year`;
    }

    // The supply areas of the postcodes, the largest first. `likely` is the one of nearly all postcodes, or null.
    function stations(postcodes) {
        const areas = Object.entries(postcodes).filter(([name]) => name).sort((a, b) => b[1] - a[1]);
        const total = Object.values(postcodes).reduce((sum, count) => sum + count, 0);
        const likely = total >= LEAST_POSTCODES && areas.length && areas[0][1] >= LIKELY_SHARE * total ? areas[0][0] : null;
        return { areas, total, unknown: postcodes[''] ?? 0, likely, tooFew: total < LEAST_POSTCODES };
    }

    // The sum per likely station, the largest first, and the part that cannot be given to one station.
    function perStation(neighbourhoods, field) {
        const sums = new Map();
        let undecided = 0;
        Object.values(neighbourhoods).forEach((data) => {
            const { likely } = stations(data.postcodes);
            const kwh = data[field] ?? 0;
            if (likely) sums.set(likely, (sums.get(likely) ?? 0) + kwh);
            else undecided += kwh;
        });
        const rows = [...sums].filter(([, kwh]) => kwh > 0).sort((a, b) => b[1] - a[1]);
        return { rows, undecided, missing: Object.values(neighbourhoods).filter((data) => data[field] === null).length };
    }

    return { VIEWS, CLASSES, NONE_COLOR, NO_DATA_COLOR, SITE_COLORS, color, rounded, amount, stations, perStation };
}));
