const test = require("node:test");
const assert = require("node:assert/strict");
const { appendPointsToRun } = require("../controllers/runController");

test("appendPointsToRun ingests chronological batches and ignores invalid or jitter points", () => {
    const t0 = Date.parse("2026-12-28T10:00:00.000Z");
    const run = {
        distance: 0,
        path: [{ lat: 28.436, lng: 77.5196, timestamp: new Date(t0) }],
    };

    // Out-of-order batch including ~55m north, ~55m east, 1 invalid point, and 1 tiny jitter point
    const added = appendPointsToRun(run, [
        { lat: 28.4365, lng: 77.5201, timestamp: t0 + 20000 },
        { lat: 999, lng: 77.52, timestamp: t0 + 5000 },
        { lat: 28.4365, lng: 77.5196, timestamp: t0 + 10000 },
        { lat: 28.43651, lng: 77.5196, timestamp: t0 + 11000 }, // ~1.1m jitter
    ]);

    assert.equal(added, 2);
    assert.equal(run.path.length, 3);
    assert.ok(run.distance > 0.09 && run.distance < 0.12, `Expected ~0.105km, got ${run.distance}`);
});

test("appendPointsToRun is idempotent when the same batch is retried", () => {
    const t0 = Date.parse("2026-12-28T10:00:00.000Z");
    const run = {
        distance: 0,
        path: [{ lat: 28.436, lng: 77.5196, timestamp: new Date(t0) }],
    };

    const batch = [
        { lat: 28.4369, lng: 77.5196, timestamp: t0 + 15000 },
        { lat: 28.4378, lng: 77.5196, timestamp: t0 + 30000 },
    ];

    const firstAdded = appendPointsToRun(run, batch);
    const firstDistance = run.distance;
    const secondAdded = appendPointsToRun(run, batch);

    assert.equal(firstAdded, 2);
    assert.equal(secondAdded, 0);
    assert.equal(run.distance, firstDistance);
    assert.equal(run.path.length, 3);
});
