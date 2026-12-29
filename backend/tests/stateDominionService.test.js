const test = require("node:test");
const assert = require("node:assert/strict");

const { getGridIdFromCoordinates } = require("../services/Gridservices");
const {
    DEFAULT_DOMINANCE_WEIGHTS,
    DEFAULT_QUALIFICATION_RULES,
    gridIdToCenter,
    resolveStateFromCoordinates,
    resolveStateFromGridId,
    calculateDominanceRankings,
} = require("../services/stateDominionService");
const indiaStatesGeo = require("../data/indiaStatesGeo.json");

test("indiaStatesGeo contains all 36 Indian States and Union Territories", () => {
    assert.equal(indiaStatesGeo.features.length, 36);
    const codes = new Set(indiaStatesGeo.features.map((f) => f.properties.stateCode));
    const names = new Set(indiaStatesGeo.features.map((f) => f.properties.name));
    assert.equal(codes.size, 36);
    assert.equal(names.size, 36);
    assert.ok(names.has("Ladakh"));
    assert.ok(names.has("Jammu and Kashmir"));
    assert.ok(names.has("Telangana"));
    assert.ok(names.has("Dadra and Nagar Haveli and Daman and Diu"));
});

test("gridIdToCenter and resolveStateFromGridId accurately map Indian coordinates to States/UTs", () => {
    const testLocations = [
        { city: "New Delhi", lat: 28.6139, lng: 77.2090, expected: "IN-DL" },
        { city: "Greater Noida", lat: 28.4360, lng: 77.5196, expected: "IN-UP" },
        { city: "Gurugram", lat: 28.4225, lng: 77.0384, expected: "IN-HR" },
        { city: "Mumbai", lat: 19.0760, lng: 72.8777, expected: "IN-MH" },
        { city: "Bengaluru", lat: 12.9716, lng: 77.5946, expected: "IN-KA" },
        { city: "Chennai", lat: 13.0827, lng: 80.2707, expected: "IN-TN" },
        { city: "Hyderabad", lat: 17.3850, lng: 78.4867, expected: "IN-TG" },
        { city: "Kolkata", lat: 22.5726, lng: 88.3639, expected: "IN-WB" },
        { city: "Jaipur", lat: 26.9124, lng: 75.7873, expected: "IN-RJ" },
        { city: "Leh", lat: 34.1526, lng: 77.5771, expected: "IN-LA" },
        { city: "Srinagar", lat: 34.0837, lng: 74.7973, expected: "IN-JK" },
        { city: "Chandigarh", lat: 30.7333, lng: 76.7794, expected: "IN-CH" },
        { city: "Panaji", lat: 15.4909, lng: 73.8278, expected: "IN-GA" },
        { city: "Puducherry", lat: 11.9416, lng: 79.8083, expected: "IN-PY" },
        { city: "Daman", lat: 20.3974, lng: 72.8328, expected: "IN-DH" },
        { city: "Gangtok", lat: 27.3314, lng: 88.6138, expected: "IN-SK" },
        { city: "Guwahati", lat: 26.1445, lng: 91.7362, expected: "IN-AS" },
        { city: "Itanagar", lat: 27.0844, lng: 93.6053, expected: "IN-AR" },
        { city: "Port Blair", lat: 11.6234, lng: 92.7265, expected: "IN-AN" },
        { city: "Kavaratti", lat: 10.5593, lng: 72.6358, expected: "IN-LD" },
    ];

    for (const loc of testLocations) {
        const direct = resolveStateFromCoordinates(loc.lat, loc.lng);
        assert.ok(direct, `Expected direct state match for ${loc.city}`);
        assert.equal(direct.stateCode, loc.expected, `Direct mismatch for ${loc.city}`);

        const gridId = getGridIdFromCoordinates(loc.lat, loc.lng);
        const center = gridIdToCenter(gridId);
        assert.ok(center, `Expected center for ${gridId}`);
        assert.ok(Math.abs(center.lat - loc.lat) < 0.02);
        assert.ok(Math.abs(center.lng - loc.lng) < 0.02);

        const resolvedCode = resolveStateFromGridId(gridId);
        assert.equal(resolvedCode, loc.expected, `Grid resolution mismatch for ${loc.city} (${gridId})`);
    }

    // Outside India (London) should return null
    assert.equal(resolveStateFromCoordinates(51.5074, -0.1278), null);
});

test("calculateDominanceRankings computes normalized (0.60 * gridShare + 0.40 * stateXpShare), excludes bots, ignores global User.xp, and enforces qualification gate", () => {
    const alice = { _id: "u1", username: "Alice", xp: 999999, level: 50, faction: "Solar Paladins", isBot: false };
    const bob = { _id: "u2", username: "Bob", xp: 100, level: 5, faction: "Imperial Vanguard", isBot: false }; // Senapati (qualifies)
    const charlie = { _id: "u3", username: "Charlie", xp: 5000, level: 10, faction: "Originals", isBot: false }; // 0 claimed grids (excluded!)
    const diana = { _id: "u4", username: "Diana", xp: 200, level: 3, faction: "Vanguard", isBot: false }; // Padatik < level 5 (excluded!)
    const phantomBot = { _id: "b1", username: "Warlord_Kaelen", xp: 50000, level: 99, faction: "obsidian", isBot: true };

    // Four Delhi grids + 1 Phantom grid in Delhi
    const dlGrid1 = getGridIdFromCoordinates(28.6139, 77.2090);
    const dlGrid2 = getGridIdFromCoordinates(28.6250, 77.2150);
    const dlGrid3 = getGridIdFromCoordinates(28.6350, 77.2250);
    const dlGrid4 = getGridIdFromCoordinates(28.6450, 77.2350);
    const dlBotGrid = getGridIdFromCoordinates(28.6550, 77.2450);

    // Human claimed grids in Delhi: Bob owns 3, Alice owns 1 (total human = 4). Bot owns 1 (ignored).
    const claimedGrids = [
        { gridId: dlGrid1, status: "claimed", ruler: bob },
        { gridId: dlGrid2, status: "claimed", ruler: bob },
        { gridId: dlGrid3, status: "claimed", ruler: bob },
        { gridId: dlGrid4, status: "claimed", ruler: alice },
        { gridId: dlBotGrid, status: "claimed", ruler: phantomBot },
    ];

    // Accumulated GridInfluence in Delhi:
    // Alice: 2000 XP (includes historical XP on grids ruled by Bob) -> 2000 / 4000 = 0.50 stateXpShare
    // Bob:   1200 XP -> 1200 / 4000 = 0.30 stateXpShare
    // Charlie: 600 XP (0 claimed grids -> excluded from podium!)
    // Diana: 200 XP (level 3 Padatik -> excluded from podium!)
    // PhantomBot: 10000 XP (excluded!)
    const influences = [
        { gridCode: dlGrid1, userId: bob, influence: 600 },
        { gridCode: dlGrid2, userId: bob, influence: 600 },
        { gridCode: dlGrid1, userId: alice, influence: 1000 },
        { gridCode: dlGrid4, userId: alice, influence: 1000 },
        { gridCode: dlGrid3, userId: charlie, influence: 600 },
        { gridCode: dlGrid2, userId: diana, influence: 200 },
        { gridCode: dlBotGrid, userId: phantomBot, influence: 10000 },
    ];

    const result = calculateDominanceRankings({ claimedGrids, influences });
    assert.deepEqual(
        { gridWeight: result.formula.gridWeight, xpWeight: result.formula.xpWeight },
        DEFAULT_DOMINANCE_WEIGHTS
    );
    assert.deepEqual(
        { minLevel: result.qualification.minLevel, minClaimedGrids: result.qualification.minClaimedGrids },
        DEFAULT_QUALIFICATION_RULES
    );
    assert.equal(result.summary.totalStates, 36);
    assert.equal(result.summary.activeStates, 1);
    assert.equal(result.summary.unclaimedStates, 35);

    const delhi = result.states.find((s) => s.stateCode === "IN-DL");
    assert.ok(delhi);
    assert.equal(delhi.status, "claimed");
    assert.equal(delhi.totalClaimedGrids, 4);
    assert.equal(delhi.totalStateXp, 4000);
    assert.equal(delhi.eligiblePlayersCount, 2); // Only Bob and Alice qualify (level >= 5 && claimedGrids >= 1)
    assert.equal(delhi.leaderboard.length, 2);

    // Bob: 0.60 * (3/4) + 0.40 * (1200/4000) = 0.45 + 0.12 = 0.57 -> Rank 1 despite lower global User.xp!
    assert.equal(delhi.ruler.userId, "u2");
    assert.equal(delhi.ruler.rank, 1);
    assert.equal(delhi.ruler.role, "State Ruler");
    assert.equal(delhi.ruler.claimedGrids, 3);
    assert.equal(delhi.ruler.stateXp, 1200);
    assert.equal(delhi.ruler.dominanceScore, 0.57);

    // Alice: 0.60 * (1/4) + 0.40 * (2000/4000) = 0.15 + 0.20 = 0.35 -> Rank 2
    assert.equal(delhi.contenders[0].userId, "u1");
    assert.equal(delhi.contenders[0].rank, 2);
    assert.equal(delhi.contenders[0].role, "First Contender");
    assert.equal(delhi.contenders[0].dominanceScore, 0.35);

    // Unclaimed state check
    const goa = result.states.find((s) => s.stateCode === "IN-GA");
    assert.equal(goa.status, "unclaimed");
    assert.equal(goa.ruler, null);
    assert.deepEqual(goa.contenders, []);
    assert.deepEqual(goa.leaderboard, []);
});

test("State remains unclaimed when only 0-grid or Padatik (level < 5) players are present", () => {
    const padatikWithGrid = { _id: "u_pad", username: "NewbieRunner", level: 4, isBot: false };
    const senapatiZeroGrid = { _id: "u_sen", username: "HighLevelZeroGrid", level: 8, isBot: false };

    const rjGrid = getGridIdFromCoordinates(26.9124, 75.7873); // Rajasthan
    const kaGrid = getGridIdFromCoordinates(12.9716, 77.5946); // Karnataka

    const result = calculateDominanceRankings({
        claimedGrids: [
            { gridId: rjGrid, status: "claimed", ruler: padatikWithGrid }, // owns grid, but level 4 (Padatik)
        ],
        influences: [
            { gridCode: rjGrid, userId: padatikWithGrid, influence: 900 },
            { gridCode: kaGrid, userId: senapatiZeroGrid, influence: 60 }, // level 8, but 0 claimed grids
        ],
    });

    const rj = result.states.find((s) => s.stateCode === "IN-RJ");
    assert.equal(rj.status, "unclaimed");
    assert.equal(rj.ruler, null);
    assert.equal(rj.eligiblePlayersCount, 0);

    const ka = result.states.find((s) => s.stateCode === "IN-KA");
    assert.equal(ka.status, "unclaimed");
    assert.equal(ka.ruler, null);
    assert.equal(ka.eligiblePlayersCount, 0);
});

test("calculateDominanceRankings uses deterministic tie-breaking and handles partial podium", () => {
    const zara = { _id: "u_z", username: "Zara", level: 5, isBot: false };
    const aarav = { _id: "u_a", username: "Aarav", level: 5, isBot: false };

    const mhGrid1 = getGridIdFromCoordinates(19.0760, 72.8777);
    const mhGrid2 = getGridIdFromCoordinates(19.0960, 72.8977);

    const result = calculateDominanceRankings({
        claimedGrids: [
            { gridId: mhGrid1, status: "claimed", ruler: zara },
            { gridId: mhGrid2, status: "claimed", ruler: aarav },
        ],
        influences: [
            { gridCode: mhGrid1, userId: zara, influence: 700 },
            { gridCode: mhGrid2, userId: aarav, influence: 700 },
        ],
    });

    const mh = result.states.find((s) => s.stateCode === "IN-MH");
    assert.equal(mh.leaderboard.length, 2); // Partial podium (< 3)
    assert.equal(mh.ruler.username, "Aarav"); // Deterministic alphabetical tie-break on identical scores
    assert.equal(mh.contenders.length, 1);
    assert.equal(mh.contenders[0].username, "Zara");
});

test("Leadership updates automatically when grid ownership usurps or state XP shifts", () => {
    const p1 = { _id: "u1", username: "VanguardOne", level: 10, isBot: false };
    const p2 = { _id: "u2", username: "ChallengerTwo", level: 8, isBot: false };

    const g1 = getGridIdFromCoordinates(12.9716, 77.5946); // Bengaluru (IN-KA)
    const g2 = getGridIdFromCoordinates(12.9816, 77.6046);

    // Before usurp: p1 rules both grids (100% gridShare) and has 1000 XP, p2 has 500 XP
    const before = calculateDominanceRankings({
        claimedGrids: [
            { gridId: g1, status: "claimed", ruler: p1 },
            { gridId: g2, status: "claimed", ruler: p1 },
        ],
        influences: [
            { gridCode: g1, userId: p1, influence: 500 },
            { gridCode: g2, userId: p1, influence: 500 },
            { gridCode: g1, userId: p2, influence: 500 },
        ],
    });
    const kaBefore = before.states.find((s) => s.stateCode === "IN-KA");
    assert.equal(kaBefore.ruler.userId, "u1");
    assert.equal(kaBefore.contenders.length, 0); // p2 has 0 claimed grids so does not qualify yet

    // After p2 usurps g1 and earns +700 XP in g1 (historical p1 XP remains attributed to p1)
    const after = calculateDominanceRankings({
        claimedGrids: [
            { gridId: g1, status: "claimed", ruler: p2 },
            { gridId: g2, status: "claimed", ruler: p1 },
        ],
        influences: [
            { gridCode: g1, userId: p1, influence: 500 },
            { gridCode: g2, userId: p1, influence: 500 },
            { gridCode: g1, userId: p2, influence: 1200 },
        ],
    });
    const kaAfter = after.states.find((s) => s.stateCode === "IN-KA");
    // Both have 1 grid (0.50 gridShare), p2 has 1200/2200 XP > p1 1000/2200 XP
    assert.equal(kaAfter.ruler.userId, "u2");
    assert.equal(kaAfter.ruler.role, "State Ruler");
    assert.equal(kaAfter.contenders[0].userId, "u1");
    assert.equal(kaAfter.contenders[0].stateXp, 1000);
});

test("territoryRoutes registers /state-dominion before /:gridId and territoryController.getStateDominion returns structured payload", async () => {
    const territoryRoutes = require("../routes/territoryRoutes");
    const getLayers = territoryRoutes.stack
        .filter((layer) => layer.route && layer.route.methods.get)
        .map((layer) => layer.route.path);

    const dominionIdx = getLayers.indexOf("/state-dominion");
    const gridIdIdx = getLayers.indexOf("/:gridId");
    assert.ok(dominionIdx !== -1, "/state-dominion GET route must be registered");
    assert.ok(gridIdIdx !== -1, "/:gridId GET route must be registered");
    assert.ok(dominionIdx < gridIdIdx, "/state-dominion must be registered before /:gridId");

    // Stub Grid.find and GridInfluence.find without touching DB
    const Grid = require("../models/Grid");
    const GridInfluence = require("../models/Gridinfluence");
    const { getStateDominion } = require("../controllers/territoryController");
    const { invalidateStateDominionCache } = require("../services/stateDominionService");

    const origGridFind = Grid.find;
    const origInfFind = GridInfluence.find;
    invalidateStateDominionCache();

    const delhiGrid = getGridIdFromCoordinates(28.6139, 77.2090);
    Grid.find = () => ({
        select: () => ({
            populate: () => ({
                lean: async () => [
                    { gridId: delhiGrid, status: "claimed", ruler: { _id: "u1", username: "ApexRunner", faction: "Originals", level: 12, isBot: false } },
                ],
            }),
        }),
    });
    GridInfluence.find = () => ({
        select: () => ({
            populate: () => ({
                populate: () => ({
                    lean: async () => [
                        { gridCode: delhiGrid, userId: { _id: "u1", username: "ApexRunner", faction: "Originals", level: 12, isBot: false }, influence: 800 },
                    ],
                }),
            }),
        }),
    });

    try {
        let statusCode = null;
        let payload = null;
        const req = { query: { includeGeo: "true", refresh: "true" }, user: { id: "u1" } };
        const res = {
            status(code) { statusCode = code; return this; },
            json(body) { payload = body; return this; },
        };
        await getStateDominion(req, res);
        assert.equal(statusCode, 200);
        assert.equal(payload.success, true);
        assert.equal(payload.data.summary.totalStates, 36);
        assert.equal(payload.data.summary.activeStates, 1);
        assert.ok(payload.data.geojson);
        assert.equal(payload.data.geojson.features.length, 36);
        const dl = payload.data.states.find((s) => s.stateCode === "IN-DL");
        assert.equal(dl.ruler.username, "ApexRunner");
        assert.equal(dl.ruler.dominanceScore, 1);
    } finally {
        Grid.find = origGridFind;
        GridInfluence.find = origInfFind;
        invalidateStateDominionCache();
    }
});

