const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
require('fake-indexeddb/auto');
const { importStageRoadbookCsv, reverseRouteWithConfig, validateRouteConfig, removeStageProfile } = require('../.test-build/route-config.js');
const { markerRouteDistance, defaultConfig } = require('../.test-build/gpx.js');
const { buildNavigationEvents, stageInstructions, initialiseSimulationNavigation, advanceNavigation, zoneEvidence, resolveZones } = require('../.test-build/events.js');
const { buildTurnCalls } = require('../.test-build/turns.js');
const { saveRouteAndConfig, loadRoutesAndConfigs } = require('../.test-build/storage.js');

function fixture() {
  const instruction = (id, number, distance, kind) => ({ id, number, routeDistance: distance, kind, label: `${number} ${kind}`, note: '' });
  const route = { id: 'two-stage-leg', contentHash: 'test-leg', name: 'Two SS', direction: 'FORWARD', importedAt: 0,
    points: Array.from({ length: 61 }, (_, i) => ({ lat: 0, lon: i * 100 / 111320, distance: i * 100, segment: 0 })),
    instructions: [
      instruction('a-start', '001', 0, 'START'), instruction('a-turn', '002', 500, 'ROADBOOK'),
      instruction('a-dz', '003', 1000, 'DZ'), instruction('a-fz', '004', 1500, 'FZ'), instruction('a-finish', '005', 2000, 'FINISH'),
      instruction('b-start', '001', 3000, 'START'), instruction('b-turn', '002', 3500, 'ROADBOOK'),
      instruction('b-dz', '003', 4000, 'DZ'), instruction('b-fz', '004', 5000, 'FZ'), instruction('b-finish', '005', 6000, 'FINISH'),
    ], quality: { totalDistance: 6000, pointCount: 61, instructionCount: 10, medianGap: 100, p95Gap: 100, maximumGap: 100, gapsOver140m: 0, lowConfidenceDistance: 0 } };
  const stage = (key, start, finish, odo) => ({ id: `ss-${key}`, name: `SS ${key.toUpperCase()}`, startRouteKm: start,
    finishRouteKm: finish, startOdoKm: odo, officialStart: '2026-12-17T15:00:00', startInstructionId: `${key}-start`, zones: [
      { id: `${key}-instruction-zone`, name: 'Village', start: { mode: 'INSTRUCTION', value: `${key}-dz` }, finish: { mode: 'INSTRUCTION', value: `${key}-fz` }, speedLimitKph: 30, officialDistanceKm: 0.75 },
      { id: `${key}-route-zone`, name: 'Route zone', start: { mode: 'ROUTE_KM', value: start + 0.1 }, finish: { mode: 'ROUTE_KM', value: start + 0.4 }, speedLimitKph: 40, officialDistanceKm: 0.32 },
      { id: `${key}-odo-zone`, name: 'ODO zone', start: { mode: 'STAGE_KM', value: odo + 1.6 }, finish: { mode: 'STAGE_KM', value: odo + 1.9 }, speedLimitKph: 20, officialDistanceKm: 0.33 },
    ] });
  return { route, config: { routeId: route.id, selectedStageId: 'ss-b', stages: [stage('a', 0, 2, 5), stage('b', 3, 6, 10)] } };
}

const csv = (extra = '') => `number,stage_km,label,kind,instruction_id,stage_id\n001,10,Start,START,,ss-b\n002,10.5,Turn,ROADBOOK,,ss-b\n003,11.1,Entry,DZ,,ss-b\n004,12.1,Exit,FZ,,ss-b\n005,13,Finish,FINISH,,ss-b${extra}`;

async function run() {
  const original = fixture();
  const untouched = JSON.stringify(original);
  validateRouteConfig(original.route, original.config);
  assert.equal(defaultConfig(original.route).stages[0].zones.length, 1, 'default SS must not inherit DZ/FZ zones from a later SS');
  const imported = importStageRoadbookCsv(original.route, original.config, 'ss-b', csv());
  assert.equal(JSON.stringify(original), untouched, 'import must not mutate inputs');
  assert.deepEqual(imported.route.instructions.filter(i => i.id.startsWith('a-')), original.route.instructions.filter(i => i.id.startsWith('a-')));
  assert.deepEqual(imported.config.stages[0], original.config.stages[0]);
  assert.equal(imported.config.stages[1].startInstructionId, 'b-start');
  assert.equal(imported.config.stages[1].zones[0].start.value, 'b-dz');
  assert.equal(imported.route.instructions.find(i => i.id === 'b-dz').routeDistance, 4100);
  assert.equal(imported.route.instructions.find(i => i.id === 'a-dz').routeDistance, 1000);
  assert.equal(imported.route.instructions.filter(i => i.number === '003').length, 2);
  const removed = removeStageProfile(imported.route, imported.config, 'ss-b');
  assert.equal(removed.config.selectedStageId, 'ss-a');
  assert.ok(removed.route.instructions.every(i => i.stageId !== 'ss-b'));
  assert.equal(removed.route.instructions.length, imported.route.instructions.length, 'removing a profile must preserve route instructions');
  validateRouteConfig(removed.route, removed.config);
  assert.throws(() => removeStageProfile(removed.route, removed.config, 'ss-a'), /at least one/);
  assert.deepEqual(stageInstructions(imported.route, imported.config.stages[0]).map(i => i.id), original.route.instructions.slice(0, 5).map(i => i.id));
  const reordered = importStageRoadbookCsv(imported.route, imported.config, 'ss-b',
    csv().split('\n').map((row, index) => index === 3 ? row.replace('003', '013').replace(',,ss-b', ',b-dz,ss-b') : row).join('\n'));
  assert.equal(reordered.route.instructions.find(i => i.id === 'b-dz').number, '013', 'explicit ID must survive renumbering');
  const duplicate = fixture();
  duplicate.route.instructions.push({ ...duplicate.route.instructions[7], id: 'b-second-003', routeDistance: 4500 });
  assert.throws(() => importStageRoadbookCsv(duplicate.route, duplicate.config, 'ss-b', csv()), /ambiguous/);
  assert.throws(() => importStageRoadbookCsv(original.route, original.config, 'ss-b', csv('\n3,11.2,Duplicate,DZ,,ss-b')), /Repeated instruction/);
  assert.throws(() => importStageRoadbookCsv(original.route, original.config, 'ss-b', csv().replace(',,ss-b', ',a-start,ss-b')), /another stage/);
  assert.throws(() => importStageRoadbookCsv(original.route, original.config, 'ss-b', csv().replace('003,11.1', '003,9')), /outside/);
  assert.throws(() => importStageRoadbookCsv(original.route, original.config, 'ss-b', csv().replace(/004[^\n]+\n/, '')), /omits an instruction/);
  assert.throws(() => importStageRoadbookCsv(original.route, original.config, 'ss-b', csv().replaceAll('ss-b', 'ss-a')), /different stage/);
  const overlapping = fixture();
  overlapping.config.stages[0].finishRouteKm = 4;
  assert.throws(() => importStageRoadbookCsv(overlapping.route, overlapping.config, 'ss-b', csv()), /overlapping stages/);

  await saveRouteAndConfig(imported.route, imported.config);
  const loaded = await loadRoutesAndConfigs();
  assert.deepEqual(loaded.routes[0], imported.route);
  assert.deepEqual(loaded.configs[imported.route.id], imported.config);
  const reversed = reverseRouteWithConfig(loaded.routes[0], loaded.configs[imported.route.id]);
  assert.equal(reversed.config.stages.length, 2);
  assert.deepEqual(reversed.config.stages.map(s => s.id), ['reverse-ss-b', 'reverse-ss-a']);
  assert.equal(reversed.config.selectedStageId, 'reverse-ss-b');
  assert.deepEqual(reversed.config.stages.map(s => [s.startRouteKm, s.finishRouteKm]), [[0, 3], [4, 6]]);
  assert.equal(reversed.config.stages[0].startInstructionId, 'reverse-b-finish');
  for (const oldStage of imported.config.stages) {
    const newStage = reversed.config.stages.find(s => s.id === `reverse-${oldStage.id}`);
    assert.equal(newStage.name, oldStage.name);
    assert.equal(newStage.startOdoKm, oldStage.startOdoKm);
    assert.equal(newStage.reviewRequired, true);
    assert.equal(newStage.officialStart, '');
    assert.equal(newStage.zones.length, oldStage.zones.length);
    oldStage.zones.forEach((oldZone, index) => {
      const newZone = newStage.zones[index];
      assert.equal(newZone.name, oldZone.name);
      assert.equal(newZone.speedLimitKph, oldZone.speedLimitKph);
      assert.equal(newZone.officialDistanceKm, oldZone.officialDistanceKm);
      assert.ok(Math.abs(markerRouteDistance(newZone.start, newStage, reversed.route) -
        (6000 - markerRouteDistance(oldZone.finish, oldStage, imported.route))) < 0.001);
      assert.ok(Math.abs(markerRouteDistance(newZone.finish, newStage, reversed.route) -
        (6000 - markerRouteDistance(oldZone.start, oldStage, imported.route))) < 0.001);
    });
  }
  assert.equal(reversed.route.instructions.find(i => i.id === 'reverse-b-dz').stageId, 'reverse-ss-b');
  const decimal = fixture(); const scale = 1.000123;
  decimal.route.points.forEach(point => { point.distance *= scale; point.lon *= scale; });
  decimal.route.quality.totalDistance *= scale;
  decimal.route.instructions.forEach(instruction => { instruction.routeDistance *= scale; });
  decimal.config.stages.forEach(stage => {
    stage.startRouteKm *= scale; stage.finishRouteKm *= scale;
    stage.zones.forEach(zone => [zone.start, zone.finish].forEach(marker => {
      if (marker.mode === 'ROUTE_KM') marker.value *= scale;
      if (marker.mode === 'STAGE_KM') marker.value = stage.startOdoKm + (marker.value - stage.startOdoKm) * scale;
    }));
  });
  const reversedDecimal = reverseRouteWithConfig(decimal.route, decimal.config);
  const roundTrip = reverseRouteWithConfig(reversedDecimal.route, reversedDecimal.config);
  for (let index = 0; index < decimal.config.stages.length; index++) {
    assert.ok(Math.abs(roundTrip.config.stages[index].startRouteKm - decimal.config.stages[index].startRouteKm) < 1e-9);
    assert.ok(Math.abs(roundTrip.config.stages[index].finishRouteKm - decimal.config.stages[index].finishRouteKm) < 1e-9);
  }
  await saveRouteAndConfig(reversed.route, reversed.config);
  const reloaded = await loadRoutesAndConfigs();
  assert.deepEqual(reloaded.configs[reversed.route.id], reversed.config);
  const reversedFromDisk = reloaded.routes.find(r => r.id === reversed.route.id);
  const stage = { ...reversed.config.stages[0], reviewRequired: false, zones: [{ id: 'start-zone', name: 'Start DZ',
    start: { mode: 'ROUTE_KM', value: 0 }, finish: { mode: 'ROUTE_KM', value: 0.3 }, speedLimitKph: 30 }] };
  const instructions = stageInstructions(reversedFromDisk, stage);
  const events = buildNavigationEvents(reversedFromDisk, stage, buildTurnCalls(reversedFromDisk));
  const initial = initialiseSimulationNavigation(events, instructions, 0, 1000, stage.startInstructionId);
  const stationary = advanceNavigation(initial, events, instructions, 0, 1250, true, { speedMps: 0, accuracy: 3 });
  assert.equal(stationary.events['zone:start-zone:dz'].state, 'UPCOMING');
  let state = advanceNavigation(initial, events, instructions, 7, 1250, true, { speedMps: 28, accuracy: 3 });
  assert.equal(state.events['zone:start-zone:dz'].state, 'PASSED');
  assert.equal(state.events['zone:start-zone:dz'].at, 1000);
  assert.equal(state.events[`instruction:${stage.startInstructionId}`].state, 'PASSED');
  assert.equal(state.events[`instruction:${stage.startInstructionId}`].at, 1000);
  const zone = resolveZones(reversedFromDisk, stage)[0];
  assert.equal(zoneEvidence(state, zone, 1250).phase, 'ACTIVE');
  for (let tick = 2; tick <= 50; tick++) state = advanceNavigation(state, events, instructions, tick * 7, 1000 + tick * 250, true, { speedMps: 28, accuracy: 3 });
  const evidence = zoneEvidence(state, zone, 13500);
  assert.equal(evidence.phase, 'COMPLETE');
  assert.equal(evidence.uncertain, false);
  assert.ok(Math.abs(evidence.elapsedSeconds - 300 / 28) < 0.001);

  await cacheLifecycle();
  console.log('multistage integration tests passed: stage CSV ownership, stable references, atomic save/reload, all reversed stage/zone modes, start-position simulation timing, bounded caches and failed updates');
}

async function cacheLifecycle() {
  const buckets = new Map([['other-app-cache', new Map()]]);
  const caches = {
    keys: async () => [...buckets.keys()],
    delete: async key => buckets.delete(key),
    open: async key => {
      if (!buckets.has(key)) buckets.set(key, new Map());
      const bucket = buckets.get(key);
      return { put: async (url, response) => bucket.set(typeof url === 'string' ? url : url.url, response.clone()),
        match: async url => bucket.get(typeof url === 'string' ? url : url.url)?.clone() };
    },
  };
  const source = fs.readFileSync('public/sw.js', 'utf8');
  const worker = (build, fail = false) => {
    const handlers = {}; let claimed = false;
    vm.runInNewContext(source.replace(/^const BUILD = .*;$/m, `const BUILD = "${build}";`), {
      self: { addEventListener: (name, fn) => handlers[name] = fn, clients: { claim: async () => { claimed = true; } }, location: { origin: 'https://test.example' } },
      caches, Response, URL,
      fetch: async url => {
        if (fail && url.endsWith('.js')) throw new Error('download interrupted');
        return new Response(url === '/' ? `<script src="/_next/static/${build}.js"></script>` : build);
      },
    });
    return { event: async name => { let pending; handlers[name]({ waitUntil: promise => pending = promise }); await pending; }, claimed: () => claimed };
  };
  const versions = () => [...buckets.keys()].filter(key => key.startsWith('xr-navigator-v1-'));
  for (const build of ['2026.12.17.1', '2026.12.17.2', '2026.12.17.3']) {
    const runtime = worker(build);
    await runtime.event('install'); await runtime.event('activate');
    assert.equal(runtime.claimed(), true);
    assert.ok(versions().length <= 2);
  }
  const beforeFailure = [...buckets.keys()];
  const failed = worker('2026.12.17.4', true);
  await assert.rejects(failed.event('install'), /incomplete/);
  assert.deepEqual([...buckets.keys()], beforeFailure);
  assert.equal(failed.claimed(), false);
  // An interrupted obsolete cache is not retained as the fallback.
  await caches.open('xr-navigator-v1-incomplete-old');
  const next = worker('2026.12.17.5');
  await next.event('install'); await next.event('activate');
  assert.deepEqual(versions(), ['xr-navigator-v1-2026.12.17.3', 'xr-navigator-v1-2026.12.17.5']);
  const active = worker('2026.12.17.6'); const waiting = worker('2026.12.17.7');
  await active.event('install'); await waiting.event('install');
  await active.event('activate');
  assert.ok(buckets.has('xr-navigator-v1-2026.12.17.7'), 'activation must preserve a newer waiting worker cache');
  await waiting.event('activate');
  assert.deepEqual(versions(), ['xr-navigator-v1-2026.12.17.6', 'xr-navigator-v1-2026.12.17.7']);
  assert.ok(buckets.has('other-app-cache'));
}

run().catch(error => { console.error(error); process.exitCode = 1; });
