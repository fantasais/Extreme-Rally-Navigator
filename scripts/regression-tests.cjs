const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
require('fake-indexeddb/auto');
const { MotionFilter } = require('../.test-build/motion.js');
const { reverseRoute, defaultConfig, importRoadbookCsv } = require('../.test-build/gpx.js');
const { buildTurnCalls } = require('../.test-build/turns.js');
const { initialiseNavigation, advanceNavigation, zoneEvidence, upcomingTurns, zoneRelevant } = require('../.test-build/events.js');
const { usableRecceFix } = require('../.test-build/recce.js');
const { RecceWriteQueue } = require('../.test-build/recce-writer.js');
const storage = require('../.test-build/storage.js');
const point = d => ({ lat: 0, lon: d / 111320, distance: d, segment: 0 });
const route = {
  id: 'r', contentHash: 'r', name: 'Route', direction: 'FORWARD', importedAt: 0,
  points: Array.from({ length: 11 }, (_, i) => point(i * 100)),
  instructions: [
    { id: 's', number: '001', kind: 'START', label: 'SS START', note: '', routeDistance: 0 },
    { id: 't', number: '002', kind: 'ROADBOOK', label: 'SHARP LEFT', note: 'Keep in', routeDistance: 400, direction: 'LEFT', severity: 'SHARP', heading: 90 },
    { id: 'dz', number: '003', kind: 'DZ', label: 'DZ', note: '', routeDistance: 600 },
    { id: 'fz', number: '004', kind: 'FZ', label: 'FZ', note: '', routeDistance: 800 },
    { id: 'f', number: '005', kind: 'FINISH', label: 'SS FINISH', note: '', routeDistance: 1000 },
  ], quality: { totalDistance: 1000 },
};
const event = { id: 'turn:t', kind: 'TURN', distance: 100, passDistance: 100 };
const fix = { speedMps: 2, accuracy: 4 };

async function run() {
  const reverse = reverseRoute(route);
  const reverseTurn = buildTurnCalls(reverse).find(t => t.source === 'PACENOTE');
  assert.equal(reverseTurn.direction, 'RIGHT');
  assert.equal(reverse.instructions.find(i => i.number === '002').heading, 270);
  assert.match(reverse.instructions.find(i => i.number === '002').label, /RIGHT/);
  const reverseStage = defaultConfig(reverse).stages[0];
  assert.ok(reverseStage.startRouteKm < 0.001);
  assert.equal(reverseStage.zones.length, 1);
  assert.equal(defaultConfig({ ...route, instructions: [] }).stages[0].zones.length, 0);

  for (const hz of [1, 5, 10]) {
    const filter = new MotionFilter(); let distance = 0;
    for (let i = 0; i <= 50 * hz; i++) {
      const t = 1000 + i * 1000 / hz;
      distance += filter.process({ ...point(i * 2 / hz), timestamp: t, receivedAt: t, accuracy: 4,
        speedMps: 2, reportedSpeedMps: 2 }).distanceDeltaM;
    }
    assert.ok(distance > 97 && distance < 101, `distance at ${hz} Hz: ${distance}`);
  }

  let nav = initialiseNavigation([event], [], 96);
  nav = advanceNavigation(nav, [event], [], 96, 1000, true, { speedMps: 0, accuracy: 4 });
  assert.equal(nav.events[event.id].state, 'UPCOMING');
  nav = advanceNavigation(nav, [event], [], 104, 2000, true, fix);
  assert.equal(nav.events[event.id].state, 'PASSED');
  assert.equal(nav.events[event.id].at, 1500);
  assert.equal(nav.transitions.length, 1);
  nav = initialiseNavigation([event], [], 90);
  nav = advanceNavigation(nav, [event], [], 90, 1000, true, fix);
  const unreliable = advanceNavigation(nav, [event], [], 110, 2000, false, fix);
  assert.equal(unreliable.events[event.id].state, 'UPCOMING');
  nav = advanceNavigation(unreliable, [event], [], 110, 11000, true, fix);
  assert.equal(nav.events[event.id].state, 'MISSED');

  const zone = { id: 'z', startDistance: 100, finishDistance: 300 };
  const zoneState = (dz, fz) => ({ events: { 'zone:z:dz': { state: dz, at: 1000 }, 'zone:z:fz': { state: fz, at: 5000 } } });
  for (const [dz, fz] of [['PASSED', 'MISSED'], ['MISSED', 'MISSED'], ['BEFORE_START', 'BEFORE_START']]) {
    const evidence = zoneEvidence(zoneState(dz, fz), zone, 6000);
    assert.equal(evidence.phase, 'COMPLETE');
    assert.equal(evidence.uncertain, true);
    assert.equal(zoneRelevant(evidence.phase, zone, 500), false);
  }
  assert.equal(zoneEvidence(zoneState('MISSED', 'UPCOMING'), zone, 6000).uncertain, true);
  assert.equal(zoneRelevant('ARMED', zone, 500), false);
  const turn = { id: 't', passDistance: 500 };
  assert.deepEqual(upcomingTurns({ events: { 'turn:t': { state: 'UPCOMING' } } }, [turn]), [turn]);
  assert.deepEqual(upcomingTurns({ events: { 'turn:t': { state: 'PASSED' } } }, [turn]), []);
  assert.equal(usableRecceFix({ timestamp: 1000, accuracy: 4 }, 2000), true);
  assert.equal(usableRecceFix({ timestamp: 1000, accuracy: 4 }, 5000), false);
  assert.equal(usableRecceFix({ timestamp: 1000, accuracy: 60 }, 2000), false);

  const imported = importRoadbookCsv(route, { startRouteKm: 0, startOdoKm: 0 },
    'number,route_km,stage_km,label,heading\n001,,0.4,SHARP LEFT,');
  assert.equal(imported.instructions[0].routeDistance, 400);
  assert.equal(imported.instructions[0].heading, undefined);
  assert.equal(imported.instructions[0].direction, 'LEFT');
  assert.throws(() => importRoadbookCsv(route, { startRouteKm: 0, startOdoKm: 0 }, 'number,route_km\n001,'), /Invalid distance/);

  const session = { id: 'recce-regression', status: 'RECORDING', startedAt: 1000, updatedAt: 1000,
    markers: [], observedFixCount: 1, acceptedFixCount: 1, acceptedDistanceM: 0, segmentCount: 1 };
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queue = new RecceWriteQueue(async (snapshot, entry) => {
    if (entry) await gate;
    await storage.persistRecceUpdate(snapshot, entry);
  });
  const entry = { sessionId: session.id, sequence: 0 };
  const gpsWrite = queue.write(session, entry);
  const markerWrite = queue.write({ ...session, markers: [{ id: 'new-marker' }] });
  release();
  await Promise.all([gpsWrite, markerWrite]);
  await queue.flush();
  assert.equal((await storage.listRecces())[0].markers[0].id, 'new-marker');
  const stored = await storage.getRecceFixes(session.id);
  await assert.rejects(storage.persistRecceUpdate({ ...session, markers: [] }, { ...entry, id: stored[0].id }));
  assert.equal((await storage.listRecces())[0].markers[0].id, 'new-marker', 'failed transaction must not overwrite session');
  assert.equal((await storage.getRecceFixes(session.id)).length, 1);
  const failedQueue = new RecceWriteQueue(async () => { throw new Error('quota exhausted'); });
  await assert.rejects(failedQueue.write(session), /quota exhausted/);
  await assert.rejects(failedQueue.flush(), /quota exhausted/);

  await testServiceWorker(true);
  await testServiceWorker(false);
  console.log('regression tests passed: reverse, distance sampling, crossing evidence, zones, turn selection, stale fixes, CSV, atomic storage, write ordering, offline lifecycle');
}

async function testServiceWorker(failAsset) {
  const previous = new Map([
    ['/', new Response('<script src="/_next/static/previous.js"></script>')],
    ...['/manifest.webmanifest', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/_next/static/previous.js']
      .map(path => [path, new Response('previous asset')]),
  ]);
  const handlers = {}; const buckets = new Map([['xr-navigator-v1-previous', previous], ['other-app', new Map()]]);
  let skipped = false;
  const caches = {
    open: async key => {
      if (!buckets.has(key)) buckets.set(key, new Map());
      const bucket = buckets.get(key);
      return { put: async (url, response) => bucket.set(typeof url === 'string' ? url : url.url, response),
        match: async url => bucket.get(typeof url === 'string' ? url : url.url) };
    },
    delete: async key => buckets.delete(key),
    keys: async () => [...buckets.keys()],
    match: async url => { for (const bucket of buckets.values()) if (bucket.has(url)) return bucket.get(url); },
  };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self: { addEventListener: (name, callback) => handlers[name] = callback,
      skipWaiting: () => { skipped = true; }, clients: { claim: async () => {} }, location: { origin: 'https://test.example' } },
    caches, URL, Response,
    fetch: async url => {
      if (url === '/_next/static/essential.js' && failAsset) throw new Error('interrupted download');
      return new Response(url === '/' ? '<script src="/_next/static/essential.js"></script>' : 'asset');
    },
  });
  let installing;
  handlers.install({ waitUntil: promise => installing = promise });
  if (failAsset) await assert.rejects(installing, /incomplete/);
  else {
    await installing;
    let activation;
    handlers.activate({ waitUntil: promise => activation = promise });
    await activation;
    let response;
    handlers.fetch({ request: { method: 'GET', url: 'https://test.example/', mode: 'navigate' }, respondWith: promise => response = promise });
    assert.match(await (await response).text(), /essential.js/);
  }
  assert.equal(skipped, false, 'updates must wait for existing windows');
  assert.ok(buckets.has('xr-navigator-v1-previous'));
  assert.ok(buckets.has('other-app'));
  if (failAsset) assert.equal(buckets.size, 2, 'failed new cache must be removed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
