(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.EnergyProfiles = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Load profiles per neighbourhood; scripts/region-data/make_profiles.py makes the files.
    const MISSING = -32768;
    const QUARTERS = 35040;
    const HOURS = 8760;
    const HOUR_MS = 3600000;
    // `hours` is the length of one step.
    const SERIES = Object.freeze({
        import: Object.freeze({ offset: 0, count: QUARTERS, start: Date.UTC(2025, 9, 31, 23), hours: 0.25 }),
        feedIn: Object.freeze({ offset: QUARTERS, count: QUARTERS, start: Date.UTC(2025, 9, 31, 23), hours: 0.25 }),
        gas: Object.freeze({ offset: 2 * QUARTERS, count: HOURS, start: Date.UTC(2025, 9, 1, 4), hours: 1 })
    });
    // Electricity taken from the grid in MWh per year: upper limit of each class.
    const CLASSES = Object.freeze([
        [1000, '#cde2fb'], [2500, '#9ec5f4'], [5000, '#5598e7'], [10000, '#256abf'], [Infinity, '#0d366b']
    ].map(Object.freeze));
    const NO_DATA_COLOR = '#c3c8d2';

    const localParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Amsterdam', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit'
    });

    // Does the modelled yearly use differ by more than half from the profile? Null when one of them is missing.
    function differsFromModel(modelKwh, profileKwh) {
        if (!Number.isFinite(modelKwh) || !Number.isFinite(profileKwh)) return null;
        return Math.max(modelKwh, profileKwh) > 1.5 * Math.min(modelKwh, profileKwh);
    }

    function classColor(kwh) {
        if (!Number.isFinite(kwh)) return NO_DATA_COLOR;
        return CLASSES.find(([limit]) => kwh / 1000 < limit)[1];
    }

    // { import, feedIn, gas }: a list of values in kWh or m³ per step, or null when not published.
    function decode(buffer) {
        const view = new DataView(buffer);
        if (view.byteLength !== 2 * (2 * QUARTERS + HOURS)) throw new Error('Unexpected profile length');
        return Object.fromEntries(Object.entries(SERIES).map(([name, { offset, count }]) => {
            const values = Array.from({ length: count }, (_, i) => view.getInt16(2 * (offset + i), true));
            return [name, values.includes(MISSING) ? null : values];
        }));
    }

    // Per step the local day ('2026-01-31') and the local time as a part of the day (0 to 95 or 0 to 23).
    const clocks = {};
    function clock(name) {
        const { start, hours, count } = SERIES[name];
        const key = `${start}/${hours}`;
        if (!clocks[key]) {
            const perHour = 1 / hours;
            const days = [];
            const slots = [];
            for (let i = 0; i < count; i += perHour) {
                const part = Object.fromEntries(localParts.formatToParts(start + i * hours * HOUR_MS).map((p) => [p.type, p.value]));
                for (let j = 0; j < perHour; j += 1) {
                    days.push(`${part.year}-${part.month}-${part.day}`);
                    slots.push(Number(part.hour) * perHour + j);
                }
            }
            clocks[key] = { days, slots };
        }
        return clocks[key];
    }

    // Total per local day: [{ x: day, y: total }]. Gas starts at 06:00, so its first and last day are left out.
    function perDay(name, values) {
        const { days } = clock(name);
        const totals = new Map();
        values.forEach((value, i) => totals.set(days[i], (totals.get(days[i]) || 0) + value));
        const result = [...totals].map(([x, y]) => ({ x, y }));
        return name === 'gas' ? result.slice(1, -1) : result;
    }

    // The mean day of one month ('2026-01'), per hour of the clock: kW or m³ per hour.
    function averageDay(name, values, month) {
        const { days, slots } = clock(name);
        const perHour = 1 / SERIES[name].hours;
        const sums = Array(24 * perHour).fill(0);
        const counts = Array(24 * perHour).fill(0);
        values.forEach((value, i) => {
            if (!days[i].startsWith(month)) return;
            sums[slots[i]] += value;
            counts[slots[i]] += 1;
        });
        return sums.map((sum, slot) => {
            const minutes = slot * SERIES[name].hours * 60;
            const time = [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');
            return { x: time, y: counts[slot] ? sum / counts[slot] * perHour : null };
        });
    }

    // Seven days from a day of the clock: kW or m³ per hour, with the label 'YYYY-MM-DD HH:MM'.
    function week(name, values, firstDay) {
        const { days, slots } = clock(name);
        const end = addDays(firstDay, 7);
        const { hours } = SERIES[name];
        const result = [];
        values.forEach((value, i) => {
            if (days[i] < firstDay || days[i] >= end) return;
            const minutes = slots[i] * hours * 60;
            const time = [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, '0')).join(':');
            result.push({ x: `${days[i]} ${time}`, y: value / hours });
        });
        return result;
    }

    function addDays(day, count) {
        return new Date(Date.parse(`${day}T00:00:00Z`) + count * 24 * HOUR_MS).toISOString().slice(0, 10);
    }

    // The Mondays and the months that exist in all series.
    function weeks() {
        const result = [];
        for (let day = '2025-11-03'; day <= '2026-09-21'; day = addDays(day, 7)) result.push(day);
        return result;
    }
    function months() {
        return Array.from({ length: 11 }, (_, i) => new Date(Date.UTC(2025, 10 + i, 1)).toISOString().slice(0, 7));
    }

    // The highest power of the year in kW, and the local moment.
    function peak(name, values) {
        const index = values.reduce((best, value, i) => (value > values[best] ? i : best), 0);
        return { value: values[index] / SERIES[name].hours, day: clock(name).days[index] };
    }

    return { CLASSES, NO_DATA_COLOR, classColor, differsFromModel, decode, perDay, averageDay, week, addDays, weeks, months, peak };
}));
