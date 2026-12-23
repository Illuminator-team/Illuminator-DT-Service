(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.Regions = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // The address of the page names the region: /dashboard/ or /Delft/. Traefik serves both from this folder.
    const REGIONS = Object.freeze({
        alkmaar: Object.freeze({
            id: 'alkmaar', title: 'Alkmaar', path: '/dashboard/', center: [52.632, 4.753], example: '1811AB, 1811AC'
        }),
        delft: Object.freeze({
            id: 'delft',
            title: 'Delft',
            path: '/Delft/',
            center: [51.99, 4.357],
            example: '2624AA, 2625AB',
            // The map layers and the scenario data that exist for this region.
            layers: Object.freeze(['gas', 'elec']),
            scenarioRegion: 'delft',
            pc6Year: 2024,
            energyYear: '1 January 2026',
            energySource: 'Stedin and Westland Infra open data, standard annual use on 1 January 2026',
            pc6: Object.freeze({ typeName: 'delft_pc6_energy', fallback: 'data/delft_energy_map.geojson' }),
            groups: 'data/delft_groups.json',
            note: 'Only buildings with their own small gas connection count. Flats with a shared boiler or district'
                + ' heating are missing, so the added load is too low there: the gas of homes in these figures is'
                + ' about 50% (Voorhof) and 35% (Buitenhof) below that of Statistics Netherlands (CBS).'
                + ' Sources: Stedin and Westland Infra open data (1 January 2026), BAG, CBS, capacity map of'
                + ' Netbeheer Nederland.'
        })
    });

    function current(pathname) {
        const folder = `/${(String(pathname).split('/')[1] ?? '').toLowerCase()}/`;
        return Object.values(REGIONS).find(({ path }) => path.toLowerCase() === folder) || REGIONS.alkmaar;
    }

    function hasLayer(region, name) {
        return !region.layers || region.layers.includes(name);
    }

    return { REGIONS, current, hasLayer };
}));
