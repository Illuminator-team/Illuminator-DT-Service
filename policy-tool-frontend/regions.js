(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.Regions = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const OUDORP_LOAD = 'No modelled station load is shown here: our model counts far too much electricity use at the Boekelermeer'
        + ' business park. The heat pump results are not affected.';

    // The address of the page names the region: /dashboard/ or /Delft/. Traefik serves both from this folder.
    const REGIONS = Object.freeze({
        alkmaar: Object.freeze({
            id: 'alkmaar', title: 'Alkmaar',
            feedInNote: 'The electricity fed into the grid is the standard yearly feed-in of the grid operator, averaged over'
                + ' all small connections, also those without solar panels.',
            energyYear: '1 January 2026',
            // HTML, shown in the postcode details. Liander and Stedin ask for this credit.
            energySource: 'open data on small connections, 1 January 2026, adapted. © Liander 2026;'
                + ' <a href="https://www.stedin.net/zakelijk/open-data/verbruiksgegevens" target="_blank"'
                + ' rel="noopener">Stedin</a>'
                + ' (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)',
            // The scenario package made from the same figures. With another package the notes on these figures are left out.
            energyPackage: 'alkmaar-2026-1',
            energyRows: 'data/alkmaar_energy_rows.json',
            gasNote: 'For homes in Alkmaar the gas use in the weather of 2025 would be about 2 to 5% more than CBS reports'
                + ' for that year.',
            // How the percentages are calculated: scripts/region-data/README.md.
            gasCheck: 'The same comparison gives about 2% more for 2023, and between 1% less and 1% more for 2024. The range comes'
                + ' from the choice of the official gas profile. A cold winter cannot be checked with CBS.',
            note: 'Gas use: open data of Liander (© Liander 2026) and Stedin (CC BY 4.0) on small connections, 1 January 2026, adapted.'
                + ' The hours follow the official gas profile of 2023. With the profile of 2025 the peak of the added electricity'
                + ' is about 3% higher in the mild winter and about 4% higher in the cold winter.',
            path: '/dashboard/', center: [52.632, 4.753], example: '1811BB, 1822CC',
            // All postcodes of a supply area, also outside Alkmaar (capaciteitskaart, edition of 20 September 2026).
            areaPostcodes: Object.freeze({
                'OS ALKMAAR 10-1i': 1265, 'OS OUDORP 10-1i': 894, 'OS OUDORP 10-2i': 564, 'OS OTERLEEK 10-2i': 731,
                'OS OTERLEEK 10-4i': 754, 'OS WARMENHUIZEN 10-1i': 971, 'OS KROMMENIE 50-1i': 931,
                'OS PURMEREND SCHAEPMANSTRAAT 50-1i': 1240
            }),
            // The scenario waits for new station loads before it can use the newest capacity map; the grid layer does not.
            mapNote: 'The electrification scenario still uses the edition of 20 September 2026: 56 postcodes have another station'
                + ' there, 1 (1813BN) has a station only there and 12 are missing. The largest group, 23 postcodes, belongs to OS HEILOO 10-1i here and to the stations'
                + ' of Oudorp in the scenario.',
            // Shown once above the stations while the server releases no station loads (SCENARIO_MAX_VIEW).
            loadNote: 'Station loads are not shown, because our model does not agree well enough with the figures of the grid'
                + ' operator yet. In the areas of Alkmaar, Heiloo and Oudorp it is 7 to 21% too low, and at the'
                + ' Boekelermeer business park it is much too high.',
            // Above the station loads on a server that does release them.
            loadWarning: "Do not use the modelled station loads and hours for decisions. They do not agree well enough with the grid operator's"
                + ' figures: 7 to 21% too low in the areas of Alkmaar, Heiloo and Oudorp, much too high at the Boekelermeer.'
                + ' The two Oterleek stations could not be compared with a figure of the grid operator.',
            neighbourhoods: 'data/alkmaar_neighbourhoods.json',
            stationNotes: Object.freeze({
                'OS OUDORP 10-1i': Object.freeze({
                    always: 'On the newest capacity map (December 2026) most of the Boekelermeer belongs to OS HEILOO 10-1i.'
                        + ' This scenario still counts it here.',
                    noLoad: OUDORP_LOAD
                }),
                'OS OUDORP 10-2i': Object.freeze({ noLoad: OUDORP_LOAD })
            }),
            // The turbines have small rotors for their power. The station loads account for that, but national figures
            // (CBS) suggest that the wind part is still 10 to 14% too high for such turbines.
            windNote: Object.freeze({
                stations: Object.freeze(['OS OTERLEEK 10-2i']),
                text: 'the hours above capacity can be somewhat too low, because the model probably counts too much wind energy.'
            }),
            heating: 'data/alkmaar_heating.geojson', profiles: 'data/profiles/alkmaar/',
            largeUsers: 'data/alkmaar_large_users.json'
        }),
        delft: Object.freeze({
            id: 'delft',
            title: 'Delft',
            path: '/Delft/',
            center: [51.99, 4.357],
            example: '2625AB, 2622JR',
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
            neighbourhoods: 'data/delft_neighbourhoods.json',
            impactNote: 'In Voorhof and Buitenhof the added load is too low: homes with a shared gas boiler are missing in the data.',
            pc6Coverage: 'Not all of Delft: only the 1.180 postcodes in the supply areas of the stations Delft 3, 6 and 7.',
            note: 'Sources: Stedin open data (1 January 2026, CC BY 4.0), BAG, CBS; supply areas of the stations: capacity map of Netbeheer Nederland.',
            noGasNote: 'In Delft this can also mean that the gas use is unknown, so the added load can be too low.',
            // Questions about the data that are still open; shown above the results.
            openPoints: Object.freeze([
                'The scenario and the gas and electricity maps do not cover all of Delft, only the 1.180 postcodes in the'
                    + ' supply areas of the stations Delft 3, 6 and 7.',
                'Voorhof: gas of homes is about 57% below CBS, both in the weather of 2024. According to CBS, 38% of'
                    + ' the homes have a shared gas boiler (2025), which is missing here. Largest gaps: Roland'
                    + ' Holstbuurt, Aart van der Leeuwbuurt and Mythologiebuurt.',
                'Buitenhof: gas of homes is about 46% below CBS, both in the weather of 2024. According to CBS, 48% of'
                    + ' the homes have a shared gas boiler (2025), which is missing here. Largest gaps:'
                    + ' Buitenhof-Noord, Gillisbuurt, Vrijheidsbuurt and Het Rode Dorp.',
                'Until this is solved, the added load is too low there. The source only has small connections; a'
                    + ' shared boiler usually has a large one.',
                'The scenario counts 177 postcodes as zero gas, so heat pumps add no load there. For 48 of them the gas'
                    + ' use is not published. In the other 129 the gas map shows the average of a range of postcodes,'
                    + ' but the source gives connections per range and not per building, so it is not known whether'
                    + ' these postcodes use gas.',
                '19 postcodes have no published electricity value.',
                'The capacity of the stations Delft 3, 6 and 7 is not published.'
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
