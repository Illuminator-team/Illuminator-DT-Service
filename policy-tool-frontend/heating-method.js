(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.HeatingMethod = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // How homes are heated now, per CBS neighbourhood. The colours stay distinct for colour-blind readers.
    const METHODS = Object.freeze([
        { id: 'gas_boiler', label: 'Own gas boiler', color: '#f2a600' },
        { id: 'block_heating', label: 'Shared gas boiler (block heating)', color: '#c0392b' },
        { id: 'district_heating', label: 'District heating', color: '#00a3a3' },
        { id: 'electric', label: 'Mainly electric', color: '#6a4ce2' }
    ].map(Object.freeze));
    const NO_DATA_COLOR = '#c3c8d2';

    // The method of most homes, or null when CBS publishes no figures.
    function mainMethod(properties) {
        const known = METHODS.filter(({ id }) => Number.isFinite(properties[id]) && properties[id] > 0);
        return known.reduce((best, method) => (
            !best || properties[method.id] > properties[best.id] ? method : best), null);
    }

    function formatShare(value) {
        return Number.isFinite(value) ? `${value}%` : 'Not available';
    }

    return { METHODS, NO_DATA_COLOR, mainMethod, formatShare };
}));
