(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.Regions = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // The address of the page names the region: /dashboard/ or /Delft/. Traefik serves both from this folder.
    const REGIONS = Object.freeze({
        alkmaar: Object.freeze({
            id: 'alkmaar', title: 'Alkmaar',
            feedInNote: 'The source calls the electricity fed into the grid "production" and does not explain the figure,'
                + ' so it is less certain.',
            path: '/dashboard/', center: [52.632, 4.753], example: '1811AB, 1811AC',
            heating: 'data/alkmaar_heating.geojson', profiles: 'data/profiles/alkmaar/'
        }),
        delft: Object.freeze({
            id: 'delft',
            title: 'Delft',
            path: '/Delft/',
            center: [51.99, 4.357],
            example: '2624AA, 2625AB',
            // The map layers and the scenario data that exist for this region.
            layers: Object.freeze(['gas', 'elec', 'heating_method', 'energy_profiles']),
            heating: 'data/delft_heating.geojson',
            profiles: 'data/profiles/delft/',
            scenarioRegion: 'delft',
            pc6Year: 2024,
            energyYear: '1 January 2026',
            // HTML, shown in the postcode details. The licence asks for this credit.
            energySource: '<a href="https://www.stedin.net/zakelijk/open-data/verbruiksgegevens" target="_blank"'
                + ' rel="noopener">Stedin open data</a>, standard annual use on 1 January 2026, adapted'
                + ' (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)',
            pc6: Object.freeze({ typeName: 'delft_pc6_energy', fallback: 'data/delft_energy_map.geojson' }),
            groups: 'data/delft_groups.json',
            note: 'Sources: Stedin open data (1 January 2026, CC BY 4.0), BAG, CBS, capacity map of Netbeheer Nederland.',
            noGasNote: 'In Delft this can also mean that the gas use is unknown, so the added load can be too low.',
            // Questions about the data that are still open; shown above the results.
            openPoints: Object.freeze([
                'Voorhof: gas of homes is about 50% below CBS (2024). According to CBS, 38% of'
                    + ' the homes have a shared gas boiler (2025), which is missing here. Largest gaps: Roland'
                    + ' Holstbuurt, Aart van der Leeuwbuurt and Mythologiebuurt.',
                'Buitenhof: gas of homes is about 37% below CBS (2024). According to CBS, 48% of'
                    + ' the homes have a shared gas boiler (2025), which is missing here. Largest gaps:'
                    + ' Buitenhof-Noord, Gillisbuurt, Vrijheidsbuurt and Het Rode Dorp.',
                'Until this is solved, the added load is too low there. The source only has small connections; a'
                    + ' shared boiler usually has a large one.',
                'The scenario counts 177 postcodes as zero gas, so heat pumps add no load there. For 48 of them the gas'
                    + ' use is not published. In the other 129 the gas map shows the average of a range of postcodes,'
                    + ' but the source gives connections per range and not per building, so it is not known whether'
                    + ' these postcodes use gas.',
                '19 postcodes have no published electricity value.',
                'The limits of the stations Delft 3, 6 and 7 are not published.'
            ])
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
