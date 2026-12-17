import { importRoadbookCsv, markerRouteDistance, reverseRoute } from "./gpx";
import type { Instruction, PositionMarker, RouteConfig, RouteRecord, StageProfile } from "./types";

const numberKey = (number: string) => number.trim().replace(/^0+(?=\d)/, "");
const finishM = (route: RouteRecord, stage: StageProfile) =>
  (stage.finishRouteKm ?? route.quality.totalDistance / 1000) * 1000;
const inside = (route: RouteRecord, stage: StageProfile, instruction: Instruction) =>
  instruction.routeDistance >= stage.startRouteKm * 1000 - 0.01 && instruction.routeDistance <= finishM(route, stage) + 0.01;

function owners(route: RouteRecord, config: RouteConfig, instruction: Instruction) {
  if (instruction.stageId) return config.stages.filter(stage => stage.id === instruction.stageId);
  const candidates = config.stages.filter(stage => inside(route, stage, instruction));
  if (instruction.kind === "START") {
    const starts = candidates.filter(stage => Math.abs(stage.startRouteKm * 1000 - instruction.routeDistance) < 0.01);
    if (starts.length) return starts;
  }
  if (instruction.kind === "FINISH") {
    const finishes = candidates.filter(stage => Math.abs(finishM(route, stage) - instruction.routeDistance) < 0.01);
    if (finishes.length) return finishes;
  }
  return candidates;
}

export function validateRouteConfig(route: RouteRecord, config: RouteConfig) {
  if (config.routeId !== route.id || !config.stages.length) throw new Error("Route setup does not match the route");
  if (!Number.isFinite(route.quality.totalDistance) || !Number.isFinite(route.points.at(-1)?.distance) ||
    Math.abs((route.points.at(-1)?.distance ?? NaN) - route.quality.totalDistance) > 0.01) {
    throw new Error("Route distance and geometry do not agree");
  }
  const ids = new Set(route.instructions.map(instruction => instruction.id));
  if (ids.size !== route.instructions.length) throw new Error("Duplicate instruction IDs in route");
  if (new Set(config.stages.map(stage => stage.id)).size !== config.stages.length ||
    !config.stages.some(stage => stage.id === config.selectedStageId)) throw new Error("Invalid stage selection or duplicate stage IDs");
  if (route.instructions.some(instruction => instruction.stageId && !config.stages.some(stage => stage.id === instruction.stageId))) {
    throw new Error("Instruction refers to an unknown stage");
  }
  for (const stage of config.stages) {
    const start = stage.startRouteKm * 1000;
    const finish = finishM(route, stage);
    if (![start, finish, stage.startOdoKm].every(Number.isFinite) || start < 0 ||
      finish <= start || finish > route.quality.totalDistance + 0.01) throw new Error(`${stage.name}: invalid stage limits`);
    const checkReference = (id: string) => {
      const instruction = route.instructions.find(candidate => candidate.id === id);
      if (!instruction || !inside(route, stage, instruction) ||
        (instruction.stageId && instruction.stageId !== stage.id)) {
        throw new Error(`${stage.name}: instruction reference is missing or belongs to another stage`);
      }
    };
    if (stage.startInstructionId) checkReference(stage.startInstructionId);
    for (const zone of stage.zones) {
      for (const marker of [zone.start, zone.finish]) {
        if (marker.mode === "INSTRUCTION") checkReference(String(marker.value));
      }
      const dz = markerRouteDistance(zone.start, stage, route);
      const fz = markerRouteDistance(zone.finish, stage, route);
      if (dz === undefined || fz === undefined || !Number.isFinite(dz) || !Number.isFinite(fz) ||
        dz < start - 0.01 || fz > finish + 0.01 || fz <= dz ||
        !Number.isFinite(zone.speedLimitKph) || zone.speedLimitKph <= 0 ||
        (zone.officialDistanceKm !== undefined && (!Number.isFinite(zone.officialDistanceKm) || zone.officialDistanceKm <= 0))) {
        throw new Error(`${stage.name} / ${zone.name}: invalid zone boundaries or speed`);
      }
    }
  }
}

// Import only the selected stage. No inputs are mutated; callers save both
// returned records in one transaction only after all references validate.
export function importStageRoadbookCsv(route: RouteRecord, config: RouteConfig, stageId: string, text: string) {
  const stage = config.stages.find(candidate => candidate.id === stageId);
  if (!stage || config.routeId !== route.id) throw new Error("Select a valid stage before importing CSV");
  const previous: Instruction[] = [];
  const retained: Instruction[] = [];
  for (const instruction of route.instructions) {
    const membership = owners(route, config, instruction);
    if (!membership.some(owner => owner.id === stageId)) {
      retained.push(instruction);
    } else {
      if (membership.length !== 1) throw new Error(`Instruction ${instruction.number} belongs to overlapping stages. Resolve the stage limits before importing.`);
      previous.push(instruction);
    }
  }
  const parsed = importRoadbookCsv(route, stage, text);
  const incomingNumbers = new Set<string>();
  const incomingIds = new Set<string>();
  const remapped = new Map<string, string>();
  const instructions = parsed.instructions.map(instruction => {
    if (!inside(route, stage, instruction)) throw new Error(`Instruction ${instruction.number} falls outside ${stage.name}`);
    const key = numberKey(instruction.number);
    if (incomingNumbers.has(key)) throw new Error(`Repeated instruction number ${instruction.number} within ${stage.name}`);
    incomingNumbers.add(key);
    if (retained.some(candidate => candidate.id === instruction.id)) throw new Error("CSV instruction_id belongs to another stage");
    const exact = previous.find(candidate => candidate.id === instruction.id);
    const candidates = previous.filter(candidate => numberKey(candidate.number) === key);
    if (!exact && candidates.length > 1) throw new Error(`Instruction ${instruction.number} is ambiguous within ${stage.name}. Supply instruction_id to identify the existing instruction.`);
    const matched = exact ?? candidates[0];
    const id = matched?.id ?? instruction.id;
    if (incomingIds.has(id)) throw new Error("CSV maps more than one row to the same instruction");
    incomingIds.add(id);
    if (matched) remapped.set(matched.id, id);
    return { ...instruction, id, stageId };
  });
  const previousIds = new Set(previous.map(instruction => instruction.id));
  const mapReference = (id: string) => {
    if (!previousIds.has(id)) return id;
    const mapped = remapped.get(id);
    if (!mapped) throw new Error("CSV omits an instruction used by a stage start or speed zone. Include its number or instruction_id, or change the boundary first.");
    return mapped;
  };
  const mapMarker = (marker: PositionMarker): PositionMarker => marker.mode === "INSTRUCTION"
    ? { ...marker, value: mapReference(String(marker.value)) } : { ...marker };
  const updatedConfig: RouteConfig = { ...config, stages: config.stages.map(candidate => ({
    ...candidate,
    startInstructionId: candidate.startInstructionId ? mapReference(candidate.startInstructionId) : undefined,
    zones: candidate.zones.map(zone => ({ ...zone, start: mapMarker(zone.start), finish: mapMarker(zone.finish) })),
  })) };
  const updatedRoute = { ...route, instructions: [...retained, ...instructions].sort((a, b) => a.routeDistance - b.routeDistance),
    quality: { ...route.quality, instructionCount: retained.length + instructions.length } };
  validateRouteConfig(updatedRoute, updatedConfig);
  return { route: updatedRoute, config: updatedConfig };
}

export function reverseRouteWithConfig(source: RouteRecord, config: RouteConfig) {
  validateRouteConfig(source, config);
  const reversed = reverseRoute(source);
  const total = source.quality.totalDistance;
  const stageIds = new Map(config.stages.map(stage => [stage.id, `reverse-${stage.id}`]));
  reversed.instructions = reversed.instructions.map(instruction => ({ ...instruction,
    stageId: instruction.stageId ? stageIds.get(instruction.stageId) : undefined }));
  const stages = config.stages.map(stage => {
    const id = stageIds.get(stage.id)!;
    const startRouteKm = (total - finishM(source, stage)) / 1000;
    const finishRouteKm = (total - stage.startRouteKm * 1000) / 1000;
    const reversedStage: StageProfile = { ...stage, id, startRouteKm, finishRouteKm,
      officialStart: "", reviewRequired: true, startInstructionId: undefined, zones: [] };
    const reverseMarker = (marker: PositionMarker): PositionMarker => {
      const oldDistance = markerRouteDistance(marker, stage, source)!;
      if (marker.mode === "INSTRUCTION") return { ...marker, value: `reverse-${marker.value}` };
      const distance = total - oldDistance;
      return { mode: marker.mode, value: marker.mode === "ROUTE_KM" ? distance / 1000
        : reversedStage.startOdoKm + (distance - startRouteKm * 1000) / 1000 };
    };
    reversedStage.zones = stage.zones.map(zone => ({ ...zone, id: `reverse-${zone.id}`,
      start: reverseMarker(zone.finish), finish: reverseMarker(zone.start) }));
    reversedStage.startInstructionId = reversed.instructions.find(instruction => instruction.kind === "START" &&
      Math.abs(instruction.routeDistance - startRouteKm * 1000) < 0.01 &&
      (!instruction.stageId || instruction.stageId === id))?.id;
    return reversedStage;
  }).sort((a, b) => a.startRouteKm - b.startRouteKm);
  const reversedConfig: RouteConfig = { routeId: reversed.id, selectedStageId: stageIds.get(config.selectedStageId)!, stages };
  validateRouteConfig(reversed, reversedConfig);
  return { route: reversed, config: reversedConfig };
}

export function removeStageProfile(route: RouteRecord, config: RouteConfig, stageId: string) {
  const stages = config.stages.filter(stage => stage.id !== stageId);
  if (!stages.length || stages.length === config.stages.length) throw new Error("Keep at least one valid stage profile");
  const updatedRoute = { ...route, instructions: route.instructions.map(instruction => instruction.stageId === stageId
    ? { ...instruction, stageId: undefined } : instruction) };
  const updatedConfig = { ...config, stages,
    selectedStageId: config.selectedStageId === stageId ? stages[0].id : config.selectedStageId };
  return { route: updatedRoute, config: updatedConfig };
}
