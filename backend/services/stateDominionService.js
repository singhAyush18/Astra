const Grid = require("../models/Grid");
const GridInfluence = require("../models/Gridinfluence");
const indiaStatesGeo = require("../data/indiaStatesGeo.json");

const GRID_SIZE_METERS = 1000;
const METERS_PER_DEGREE_LAT = 111320;

const DEFAULT_DOMINANCE_WEIGHTS = Object.freeze({
    gridWeight: 0.60,
    xpWeight: 0.40,
});

const DEFAULT_QUALIFICATION_RULES = Object.freeze({
    minLevel: 5, // Strictly above Padatik (Levels 1-4); Senapati begins at Level 5
    minClaimedGrids: 1, // Must hold at least 1 claimed grid in that state
});

const ROLE_BY_RANK = {
    1: "State Ruler",
    2: "First Contender",
    3: "Second Contender",
};

const CACHE_TTL_MS = 30 * 1000; // 30s short TTL cache for aggregated rankings

// Permanent cache: gridId -> stateCode | null (grid geometry is immutable)
const gridStateCache = new Map();

// Short-lived cache for aggregated state rankings
let dominionCache = {
    expiresAt: 0,
    data: null,
};

/**
 * Inverts a 1000m gridId ("R{row}-C{col}") back into its geographic center { lat, lng }.
 * Matches Gridservices.js, frontend LiveGridMap.jsx, and mobile TerritoryMapScreen.js.
 */
function gridIdToCenter(gridId) {
    if (!gridId || typeof gridId !== "string") return null;
    const match = gridId.match(/^R(-?\d+)-C(-?\d+)$/);
    if (!match) return null;

    const row = parseInt(match[1], 10);
    const col = parseInt(match[2], 10);

    const minLat = (row * GRID_SIZE_METERS) / METERS_PER_DEGREE_LAT;
    const maxLat = ((row + 1) * GRID_SIZE_METERS) / METERS_PER_DEGREE_LAT;
    const centerLat = (minLat + maxLat) / 2;

    const metersPerDegreeLng = METERS_PER_DEGREE_LAT * Math.cos((centerLat * Math.PI) / 180);
    if (!metersPerDegreeLng) return null;

    const minLng = (col * GRID_SIZE_METERS) / metersPerDegreeLng;
    const maxLng = ((col + 1) * GRID_SIZE_METERS) / metersPerDegreeLng;
    const centerLng = (minLng + maxLng) / 2;

    return { lat: centerLat, lng: centerLng };
}

/**
 * Ray-casting point-in-ring test for [lng, lat] coordinates.
 */
function pointInRing(lng, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0];
        const yi = ring[i][1];
        const xj = ring[j][0];
        const yj = ring[j][1];

        const intersect =
            (yi > lat) !== (yj > lat) &&
            lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
}

/**
 * Checks if [lng, lat] falls inside a Polygon (outer ring minus holes).
 */
function pointInPolygonRings(lng, lat, rings) {
    if (!rings || rings.length === 0 || !pointInRing(lng, lat, rings[0])) {
        return false;
    }
    for (let i = 1; i < rings.length; i++) {
        if (pointInRing(lng, lat, rings[i])) {
            return false;
        }
    }
    return true;
}

/**
 * Checks if [lng, lat] falls inside a GeoJSON Polygon or MultiPolygon geometry.
 */
function pointInGeometry(lng, lat, geometry) {
    if (!geometry) return false;
    if (geometry.type === "Polygon") {
        return pointInPolygonRings(lng, lat, geometry.coordinates);
    }
    if (geometry.type === "MultiPolygon") {
        for (const polygonRings of geometry.coordinates) {
            if (pointInPolygonRings(lng, lat, polygonRings)) {
                return true;
            }
        }
    }
    return false;
}

const COASTAL_SNAP_TOLERANCE_DEG = 0.05; // ~5.5 km buffer for coastal/island grids near simplified shorelines

function distToSegmentSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    if (dx === 0 && dy === 0) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    return (px - projX) * (px - projX) + (py - projY) * (py - projY);
}

function minDistSqToGeometry(lng, lat, geometry) {
    if (!geometry) return Infinity;
    const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    let best = Infinity;
    for (const poly of polys) {
        const outerRing = poly[0];
        if (!outerRing) continue;
        for (let i = 0; i < outerRing.length - 1; i++) {
            const dSq = distToSegmentSq(
                lng,
                lat,
                outerRing[i][0],
                outerRing[i][1],
                outerRing[i + 1][0],
                outerRing[i + 1][1]
            );
            if (dSq < best) best = dSq;
        }
    }
    return best;
}

/**
 * Resolves a coordinate { lat, lng } to an Indian State/UT feature descriptor, or null if outside India.
 */
function resolveStateFromCoordinates(lat, lng, features = indiaStatesGeo.features) {
    if (typeof lat !== "number" || typeof lng !== "number" || Number.isNaN(lat) || Number.isNaN(lng)) {
        return null;
    }

    for (const feature of features) {
        const bbox = feature.properties?.bbox;
        if (bbox) {
            const [minLng, minLat, maxLng, maxLat] = bbox;
            if (lng < minLng || lng > maxLng || lat < minLat || lat > maxLat) {
                continue;
            }
        }
        if (pointInGeometry(lng, lat, feature.geometry)) {
            return feature.properties;
        }
    }

    // Coastal / island shoreline buffer fallback for points within ~5.5km of simplified border vertices
    let bestProps = null;
    let bestDistSq = COASTAL_SNAP_TOLERANCE_DEG * COASTAL_SNAP_TOLERANCE_DEG;
    for (const feature of features) {
        const bbox = feature.properties?.bbox;
        if (bbox) {
            const [minLng, minLat, maxLng, maxLat] = bbox;
            if (
                lng < minLng - COASTAL_SNAP_TOLERANCE_DEG ||
                lng > maxLng + COASTAL_SNAP_TOLERANCE_DEG ||
                lat < minLat - COASTAL_SNAP_TOLERANCE_DEG ||
                lat > maxLat + COASTAL_SNAP_TOLERANCE_DEG
            ) {
                continue;
            }
        }
        const dSq = minDistSqToGeometry(lng, lat, feature.geometry);
        if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            bestProps = feature.properties;
        }
    }

    if (bestProps) return bestProps;

    // Lakshadweep archipelago fallback (source boundary only contains Minicoy; northern atolls incl. Kavaratti lie within 71.8E-74.0E, 8.0N-12.2N)
    if (lng >= 71.8 && lng <= 74.0 && lat >= 8.0 && lat <= 12.2) {
        const ld = features.find((f) => f.properties?.stateCode === "IN-LD");
        if (ld) return ld.properties;
    }

    return null;
}

/**
 * Resolves a gridId ("R{row}-C{col}") to an Indian stateCode (e.g. "IN-DL"), cached permanently.
 */
function resolveStateFromGridId(gridId) {
    if (!gridId) return null;
    if (gridStateCache.has(gridId)) {
        return gridStateCache.get(gridId);
    }

    const center = gridIdToCenter(gridId);
    if (!center) {
        gridStateCache.set(gridId, null);
        return null;
    }

    const matched = resolveStateFromCoordinates(center.lat, center.lng);
    const stateCode = matched ? matched.stateCode : null;
    gridStateCache.set(gridId, stateCode);
    return stateCode;
}

function roundScore(value, decimals = 6) {
    const factor = Math.pow(10, decimals);
    return Math.round(value * factor) / factor;
}

/**
 * Pure calculation engine that aggregates claimed grids and GridInfluence records per Indian State/UT,
 * excludes phantom bots (isBot === true), computes normalized weighted dominance scores,
 * applies deterministic tie-breaking, and produces top-3 leadership rankings per state.
 */
function calculateDominanceRankings({
    claimedGrids = [],
    influences = [],
    weights = DEFAULT_DOMINANCE_WEIGHTS,
    qualification = DEFAULT_QUALIFICATION_RULES,
    features = indiaStatesGeo.features,
} = {}) {
    const gridWeight = typeof weights?.gridWeight === "number" ? weights.gridWeight : DEFAULT_DOMINANCE_WEIGHTS.gridWeight;
    const xpWeight = typeof weights?.xpWeight === "number" ? weights.xpWeight : DEFAULT_DOMINANCE_WEIGHTS.xpWeight;
    const minLevel = typeof qualification?.minLevel === "number" ? qualification.minLevel : DEFAULT_QUALIFICATION_RULES.minLevel;
    const minClaimedGrids = typeof qualification?.minClaimedGrids === "number" ? qualification.minClaimedGrids : DEFAULT_QUALIFICATION_RULES.minClaimedGrids;

    // Initialize state buckets for all 36 Indian States & UTs
    const stateBuckets = new Map();
    for (const feature of features) {
        const props = feature.properties;
        stateBuckets.set(props.stateCode, {
            stateCode: props.stateCode,
            name: props.name,
            category: props.category,
            center: props.labelCenter,
            bbox: props.bbox,
            totalClaimedGrids: 0,
            totalStateXp: 0,
            players: new Map(), // userIdStr -> { user, claimedGrids, stateXp }
        });
    }

    const ensurePlayerEntry = (bucket, userDoc) => {
        const userIdStr = (userDoc._id || userDoc.id || "").toString();
        if (!userIdStr) return null;
        if (!bucket.players.has(userIdStr)) {
            bucket.players.set(userIdStr, {
                userId: userIdStr,
                username: userDoc.username || "Unknown Runner",
                faction: userDoc.faction || "Imperial Vanguard",
                level: userDoc.level || 1,
                profilePicture: userDoc.profilePicture || null,
                claimedGrids: 0,
                stateXp: 0,
            });
        }
        return bucket.players.get(userIdStr);
    };

    // 1. Attribute currently claimed grids (excluding phantom bots)
    for (const grid of claimedGrids) {
        if (!grid || grid.status !== "claimed" || !grid.ruler) continue;
        if (grid.ruler.isBot) continue;

        const stateCode = resolveStateFromGridId(grid.gridId);
        if (!stateCode) continue;

        const bucket = stateBuckets.get(stateCode);
        if (!bucket) continue;

        const entry = ensurePlayerEntry(bucket, grid.ruler);
        if (!entry) continue;

        entry.claimedGrids += 1;
        bucket.totalClaimedGrids += 1;
    }

    // 2. Attribute accumulated GridInfluence.influence per state (excluding phantom bots)
    for (const inf of influences) {
        if (!inf || !inf.userId || inf.userId.isBot) continue;
        const influenceValue = Number(inf.influence) || 0;
        if (influenceValue <= 0) continue;

        const gridCode = inf.gridCode || inf.gridId?.gridId;
        if (!gridCode) continue;

        const stateCode = resolveStateFromGridId(gridCode);
        if (!stateCode) continue;

        const bucket = stateBuckets.get(stateCode);
        if (!bucket) continue;

        const entry = ensurePlayerEntry(bucket, inf.userId);
        if (!entry) continue;

        entry.stateXp += influenceValue;
        bucket.totalStateXp += influenceValue;
    }

    // 3. Score, rank, and format all 36 states
    const states = [];
    for (const bucket of stateBuckets.values()) {
        const eligible = [];
        for (const p of bucket.players.values()) {
            // Qualification gate: must be above Padatik (level >= minLevel) AND hold at least minClaimedGrids in this state
            if ((p.level || 1) < minLevel || p.claimedGrids < minClaimedGrids) continue;

            const gridShare = bucket.totalClaimedGrids > 0 ? p.claimedGrids / bucket.totalClaimedGrids : 0;
            const stateXpShare = bucket.totalStateXp > 0 ? p.stateXp / bucket.totalStateXp : 0;
            const dominanceScore = gridWeight * gridShare + xpWeight * stateXpShare;

            eligible.push({
                userId: p.userId,
                username: p.username,
                faction: p.faction,
                level: p.level,
                profilePicture: p.profilePicture,
                claimedGrids: p.claimedGrids,
                stateXp: Math.round(p.stateXp),
                gridShare: roundScore(gridShare),
                stateXpShare: roundScore(stateXpShare),
                dominanceScore: roundScore(dominanceScore),
            });
        }

        // Deterministic tie-breaking: dominanceScore -> claimedGrids -> stateXp -> username -> userId
        eligible.sort((a, b) => {
            if (Math.abs(b.dominanceScore - a.dominanceScore) > 1e-12) {
                return b.dominanceScore - a.dominanceScore;
            }
            if (b.claimedGrids !== a.claimedGrids) {
                return b.claimedGrids - a.claimedGrids;
            }
            if (b.stateXp !== a.stateXp) {
                return b.stateXp - a.stateXp;
            }
            const nameCmp = a.username.localeCompare(b.username);
            if (nameCmp !== 0) return nameCmp;
            return a.userId.localeCompare(b.userId);
        });

        const top3 = eligible.slice(0, 3).map((player, idx) => ({
            rank: idx + 1,
            role: ROLE_BY_RANK[idx + 1],
            ...player,
        }));

        states.push({
            stateCode: bucket.stateCode,
            name: bucket.name,
            category: bucket.category,
            center: bucket.center,
            bbox: bucket.bbox,
            status: top3.length > 0 ? "claimed" : "unclaimed",
            totalClaimedGrids: bucket.totalClaimedGrids,
            totalStateXp: Math.round(bucket.totalStateXp),
            eligiblePlayersCount: eligible.length,
            ruler: top3[0] || null,
            contenders: top3.slice(1),
            leaderboard: top3,
        });
    }

    return {
        formula: {
            gridWeight,
            xpWeight,
            expression: `(${gridWeight.toFixed(2)} * gridShare) + (${xpWeight.toFixed(2)} * stateXpShare)`,
        },
        qualification: {
            minLevel,
            minClaimedGrids,
            minRankName: "Senapati",
        },
        summary: {
            totalStates: states.length,
            activeStates: states.filter((s) => s.status === "claimed").length,
            unclaimedStates: states.filter((s) => s.status === "unclaimed").length,
            totalClaimedGridsInIndia: states.reduce((sum, s) => sum + s.totalClaimedGrids, 0),
            totalStateXpInIndia: states.reduce((sum, s) => sum + s.totalStateXp, 0),
        },
        states,
    };
}

function invalidateStateDominionCache() {
    dominionCache = { expiresAt: 0, data: null };
}

/**
 * Fetches live MongoDB grids & influences and returns calculated State Dominion rankings.
 */
async function getStateDominionData({ stateCode = null, includeGeo = false, bypassCache = false } = {}) {
    const now = Date.now();
    let computed;

    if (!bypassCache && dominionCache.data && dominionCache.expiresAt > now) {
        computed = dominionCache.data;
    } else {
        const [claimedGrids, influences] = await Promise.all([
            Grid.find({ status: "claimed", ruler: { $ne: null } })
                .select("gridId status ruler")
                .populate("ruler", "username faction level profilePicture isBot")
                .lean(),
            GridInfluence.find({ influence: { $gt: 0 } })
                .select("gridId gridCode userId influence")
                .populate("gridId", "gridId")
                .populate("userId", "username faction level profilePicture isBot")
                .lean(),
        ]);

        computed = calculateDominanceRankings({ claimedGrids, influences });
        dominionCache = {
            expiresAt: now + CACHE_TTL_MS,
            data: computed,
        };
    }

    let states = computed.states;
    if (stateCode) {
        const upper = stateCode.toString().toUpperCase();
        states = states.filter((s) => s.stateCode === upper);
    }

    const result = {
        formula: computed.formula,
        qualification: computed.qualification,
        summary: computed.summary,
        states,
    };

    if (includeGeo) {
        if (stateCode) {
            const upper = stateCode.toString().toUpperCase();
            result.geojson = {
                type: "FeatureCollection",
                features: indiaStatesGeo.features.filter((f) => f.properties.stateCode === upper),
            };
        } else {
            result.geojson = indiaStatesGeo;
        }
    }

    return result;
}

module.exports = {
    DEFAULT_DOMINANCE_WEIGHTS,
    DEFAULT_QUALIFICATION_RULES,
    gridIdToCenter,
    pointInRing,
    pointInGeometry,
    resolveStateFromCoordinates,
    resolveStateFromGridId,
    calculateDominanceRankings,
    getStateDominionData,
    invalidateStateDominionCache,
};
