// File 5: app/core/gpx.ts
export function addEmptyZone(stage: StageProfile): ZoneDefinition {
  return {
    id: `zone-${crypto.randomUUID()}`,
    name: `ZONE ${stage.zones.length + 1}`,
    start: { mode: "STAGE_KM", value: stage.startOdoKm },
    finish: { mode: "STAGE_KM", value: stage.startOdoKm + 0.1 },
    speedLimitKph: 30,
  };
}

export function defaultStage(route: RouteRecord): StageProfile {
  const start = route.instructions.find((instruction) => instruction.kind === "START");
  const finish = route.instructions.find(
    (instruction) =>
      instruction.kind === "FINISH" &&
      instruction.routeDistance > (start?.routeDistance ?? -1),
  );

  // FIX #4: If no finish found, use total distance as fallback
  const startRouteKm = (start?.routeDistance || 0) / 1_000;
  const finishRouteKm = finish 
    ? finish.routeDistance / 1_000 
    : route.quality.totalDistance / 1_000;

  const zones: ZoneDefinition[] = [];
  let openDz: Instruction | undefined;
  route.instructions.forEach((instruction) => {
    if (instruction.kind === "DZ") openDz = instruction;
    if (instruction.kind === "FZ" && openDz && instruction.routeDistance > openDz.routeDistance) {
      zones.push({
        id: `zone-${openDz.id}-${instruction.id}`,
        name: `ZONE ${zones.length + 1}`,
        start: { mode: "INSTRUCTION", value: openDz.id },
        finish: { mode: "INSTRUCTION", value: instruction.id },
        speedLimitKph: 30,
      });
      openDz = undefined;
    }
  });

  // FIX #5: Only add empty zone if no zones exist
  const addedEmptyZone = zones.length === 0 && 
    !route.instructions.find((instruction) => instruction.kind === "START");
  
  return {
    id: `stage-${crypto.randomUUID()}`,
    name: "SS 1",
    officialStart: localDateTime(new Date(Date.now() + 5 * 60_000)),
    startRouteKm,
    finishRouteKm,
    startOdoKm: 0,
    startInstructionId: start?.id,
    zones: addedEmptyZone ? [...zones, addEmptyZone({ 
      start: { mode: "STAGE_KM", value: startRouteKm }, 
      finish: { mode: "STAGE_KM", value: finishRouteKm } 
    })] : zones,
  };
}
