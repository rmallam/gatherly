/**
 * Shared helpers for computing Adults / Kids (with Age Groups) and
 * Vegetarian / Non-Veg catering breakdowns across Host Overview, Guest List,
 * Attendance Stats, and CSV Exports.
 */

export const KID_AGE_GROUPS = [
    { key: '0-4', shortLabel: '0–4 yrs', label: 'Toddler (0–4 yrs)', emoji: '👶' },
    { key: '5-9', shortLabel: '5–9 yrs', label: 'Kids (5–9 yrs)', emoji: '🧒' },
    { key: '10-13', shortLabel: '10–13 yrs', label: 'Pre-Teen (10–13 yrs)', emoji: '⚽' },
    { key: '14-17', shortLabel: '14–17 yrs', label: 'Teen (14–17 yrs)', emoji: '🎧' },
];

export const SPECIAL_DIET_TAGS = [
    'None',
    'Vegan',
    'Jain',
    'Halal',
    'Gluten-Free',
    'Nut Allergy',
];

const VALID_AGE_KEYS = new Set(KID_AGE_GROUPS.map((g) => g.key));

export function normalizeKidsAges(rawAges, kidsCount = 0) {
    const safeKids = Math.max(0, parseInt(kidsCount || 0, 10) || 0);
    if (safeKids === 0) return [];
    let arr = rawAges;
    if (typeof arr === 'string') {
        try {
            arr = JSON.parse(arr);
        } catch {
            arr = arr.split(',').map((s) => s.trim());
        }
    }
    if (!Array.isArray(arr)) return [];
    return arr
        .map((a) => String(a || '').trim())
        .filter((a) => VALID_AGE_KEYS.has(a))
        .slice(0, safeKids);
}

/**
 * Extracts normalized { total, adults, kids, kidsAges, veg, nonVeg, unspecifiedFood, specialDiet }
 * for a single guest record, gracefully supporting both structured DB columns and legacy strings.
 */
export function getGuestPartySplit(guest) {
    if (!guest) {
        return {
            total: 0,
            adults: 0,
            kids: 0,
            kidsAges: [],
            veg: 0,
            nonVeg: 0,
            unspecifiedFood: 0,
            hasFoodSplit: false,
            specialDiet: null,
        };
    }

    const rawKids =
        guest.kids_count !== null && guest.kids_count !== undefined
            ? Math.max(0, parseInt(guest.kids_count, 10) || 0)
            : 0;
    const rawAdults =
        guest.adults_count !== null && guest.adults_count !== undefined
            ? Math.max(1, parseInt(guest.adults_count, 10) || 1)
            : null;
    const fallbackTotal = Math.max(1, parseInt(guest.expected_party_size || 1, 10) || 1);

    const adults = rawAdults !== null ? rawAdults : Math.max(1, fallbackTotal - rawKids);
    const kids = rawAdults !== null ? rawKids : Math.min(rawKids, Math.max(0, fallbackTotal - 1));
    const total = rawAdults !== null ? adults + kids : Math.max(fallbackTotal, adults + kids);
    const kidsAges = normalizeKidsAges(guest.kids_ages, kids);

    // Food preference resolution (structured veg_count / non_veg_count first, then legacy dietary_restrictions)
    let veg = null;
    let nonVeg = null;
    if (
        (guest.veg_count !== null && guest.veg_count !== undefined) ||
        (guest.non_veg_count !== null && guest.non_veg_count !== undefined)
    ) {
        veg = Math.min(total, Math.max(0, parseInt(guest.veg_count || 0, 10) || 0));
        nonVeg =
            guest.non_veg_count !== null && guest.non_veg_count !== undefined
                ? Math.min(total - veg, Math.max(0, parseInt(guest.non_veg_count || 0, 10) || 0))
                : Math.max(0, total - veg);
    } else if (guest.dietary_restrictions) {
        const lower = String(guest.dietary_restrictions).toLowerCase();
        if (/\b(veg|vegetarian|vegan|jain)\b/.test(lower) && !/non[-\s]?veg/.test(lower)) {
            veg = total;
            nonVeg = 0;
        } else if (/non[-\s]?veg/.test(lower)) {
            veg = 0;
            nonVeg = total;
        }
    }

    const hasFoodSplit = veg !== null || nonVeg !== null;
    const safeVeg = hasFoodSplit ? veg || 0 : 0;
    const safeNonVeg = hasFoodSplit ? nonVeg || 0 : 0;
    const unspecifiedFood = Math.max(0, total - safeVeg - safeNonVeg);

    // Clean special diet / allergy label (excluding plain "Vegetarian" / "Non-Veg" / "None")
    let specialDiet = null;
    if (guest.dietary_restrictions) {
        const parts = String(guest.dietary_restrictions)
            .split(/[•,]/)
            .map((s) => s.trim())
            .filter(
                (s) =>
                    s &&
                    !/^(none|vegetarian|veg|non-veg|non veg|\d+\s*veg|\d+\s*non-veg)$/i.test(s)
            );
        if (parts.length > 0) {
            specialDiet = parts.join(', ');
        }
    }

    return {
        total,
        adults,
        kids,
        kidsAges,
        veg: safeVeg,
        nonVeg: safeNonVeg,
        unspecifiedFood,
        hasFoodSplit,
        specialDiet,
    };
}

/**
 * Aggregates full event headcount & catering breakdown for Host Overview:
 * - Adults vs Kids (Going & Maybe)
 * - Kids Age Group counts (0–4, 5–9, 10–13, 14–17, Unspecified)
 * - Veg vs Non-Veg vs Yet-to-Specify headcounts
 * - Special Dietary & Allergy tags
 */
export function computeEventHeadcountBreakdown(guests = []) {
    const valid = (guests || []).filter(Boolean);

    const bucketTemplate = () => ({
        rsvpCount: 0,
        totalHeadcount: 0,
        adults: 0,
        kids: 0,
        veg: 0,
        nonVeg: 0,
        unspecifiedFood: 0,
    });

    const going = bucketTemplate();
    const maybe = bucketTemplate();
    const ageMap = new Map(
        [
            ...KID_AGE_GROUPS.map((g) => [
                g.key,
                { ...g, goingCount: 0, maybeCount: 0, totalCount: 0, families: [] },
            ]),
            [
                'unspecified',
                {
                    key: 'unspecified',
                    shortLabel: 'Age not set',
                    label: 'Kids (Age not specified)',
                    emoji: '🧒',
                    goingCount: 0,
                    maybeCount: 0,
                    totalCount: 0,
                    families: [],
                },
            ],
        ]
    );

    const specialDietMap = new Map();

    for (const g of valid) {
        const isGoing = g.rsvp_status === 'going' || g.rsvp === true;
        const isMaybe = !isGoing && g.rsvp_status === 'maybe';
        if (!isGoing && !isMaybe) continue;

        const split = getGuestPartySplit(g);
        const target = isGoing ? going : maybe;

        target.rsvpCount += 1;
        target.totalHeadcount += split.total;
        target.adults += split.adults;
        target.kids += split.kids;
        target.veg += split.veg;
        target.nonVeg += split.nonVeg;
        target.unspecifiedFood += split.unspecifiedFood;

        if (split.kids > 0) {
            for (let i = 0; i < split.kids; i += 1) {
                const ageKey = split.kidsAges[i] || 'unspecified';
                const entry = ageMap.get(ageKey) || ageMap.get('unspecified');
                if (isGoing) entry.goingCount += 1;
                else entry.maybeCount += 1;
                entry.totalCount += 1;
                if (g.name && !entry.families.includes(g.name)) {
                    entry.families.push(g.name);
                }
            }
        }

        if (split.specialDiet) {
            for (const tag of split.specialDiet.split(',').map((s) => s.trim()).filter(Boolean)) {
                const existing = specialDietMap.get(tag) || {
                    label: tag,
                    count: 0,
                    names: [],
                };
                existing.count += 1;
                if (g.name && !existing.names.includes(g.name)) {
                    existing.names.push(g.name);
                }
                specialDietMap.set(tag, existing);
            }
        }
    }

    const kidsAgeBreakdown = Array.from(ageMap.values()).filter((item) => item.totalCount > 0);
    const specialDietarySummary = Array.from(specialDietMap.values()).sort(
        (a, b) => b.count - a.count
    );

    return {
        going,
        maybe,
        kidsAgeBreakdown,
        specialDietarySummary,
    };
}
