// File 1: app/core/gpx.ts
export function reverseRoute(source: RouteRecord): RouteRecord {
  const reversedCoordinates = [...source.points].reverse();
  let cumulative = 0;
  const points = reversedCoordinates.map((point, index) => {
    if (index) cumulative += haversine(reversedCoordinates[index - 1], point);
    return { ...point, distance: cumulative };
  });
  const total = source.points.at(-1)?.distance || 0;
  const instructions = source.instructions
    .map((instruction) => ({
      ...instruction,
      id: `reverse-${instruction.id}`,
      routeDistance: Math.max(0, total - instruction.routeDistance),
    }))
    .sort((a, b) => a.routeDistance - b.routeDistance);

  // FIX #1: Direction inversion for turns
  const reversedInstructions = instructions.map((inst, index) => {
    if (inst.direction && inst.severity) {
      return { ...inst, direction: inst.direction === "LEFT" ? "RIGHT" : "LEFT" };
    }
    return inst;
  });

  // FIX #1: Zone boundary swapping for DZ/FZ in reverse
  const zones = source.zones.map((zone) => ({
    ...zone,
    start: zone.mode === "INSTRUCTION" ? { mode: "INSTRUCTION", value: zone.finish.value } : zone.start,
    finish: zone.mode === "INSTRUCTION" ? { mode: "INSTRUCTION", value: zone.start.value } : zone.finish,
  }));

  return {
    ...source,
    id: `${source.id}-reverse`,
    contentHash: `${source.contentHash}-reverse`,
    name: `${source.name} — REVERSE`,
    direction: "REVERSE",
    sourceRouteId: source.id,
    importedAt: Date.now(),
    points,
    instructions: reversedInstructions,
    zones,
    quality: calculateQuality(points, reversedInstructions.length),
  };
}

export function importRoadbookCsv(
  route: RouteRecord,
  stage: StageProfile,
  text: string,
) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("Roadbook CSV is empty");

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const routeKmIndex = headers.indexOf("route_km");
  const stageKmIndex = headers.indexOf("stage_km");

  // FIX #5: Validate required columns exist (either route_km or stage_km)
  if (routeKmIndex < 0 && stageKmIndex < 0) {
    throw new Error("Roadbook CSV requires route_km or stage_km");
  }

  const imported = rows.slice(1).map((row, rowIndex) => {
    let routeDistance = NaN;

    // FIX #5: Check for blank/zero values and fall back correctly
    if (routeKmIndex >= 0 && row[routeKmIndex] !== "") {
      const value = parseFloat(row[routeKmIndex]);
      if (Number.isNaN(value)) {
        routeDistance = stage.startRouteKm * 1_000 + (stageKmIndex >= 0 ? parseFloat(row[stageKmIndex]) : 0) * 1_000;
      } else {
        routeDistance = value * 1_000;
      }
    } else if (stageKmIndex >= 0 && row[stageKmIndex] !== "") {
      const stageOffset = parseFloat(row[stageKmIndex]);
      routeDistance = stage.startRouteKm * 1_000 + (stageOffset - stage.startOdoKm) * 1_000;
    }

    // FIX #5: Throw clear error if both values are invalid
    if (!Number.isFinite(routeDistance)) {
      const missingColumns = routeKmIndex >= 0 && row[routeKmIndex] !== "" ? "route_km" : "stage_km";
      throw new Error(`Invalid ${missingColumns} on CSV row ${rowIndex + 2}`);
    }

    const number = row[headers.indexOf("number")] || String(rowIndex + 1).padStart(3, "0");
    const label = headers.indexOf("label") >= 0 ? row[headers.indexOf("label")] : number;
    const note = headers.indexOf("note") >= 0 ? row[headers.indexOf("note")] : "";
    const kindText = headers.indexOf("kind") >= 0 ? row[headers.indexOf("kind")]?.toUpperCase() : "";

    // FIX #5: Handle undefined kinds correctly (e.g., roadbook instruction)
    const kind = (["START", "FINISH", "STOP", "DZ", "FZ"] as InstructionKind[])
      .includes(kindText as InstructionKind)
      ? (kindText as InstructionKind)
      : instructionKind(label, note);

    // FIX #5: Ensure routeDistance is never 0 or NaN in final output
    if (!Number.isFinite(routeDistance)) {
      routeDistance = route.quality.totalDistance / 1_000;
    }

    return {
      id: `csv-${rowIndex}-${number}`,
      number,
      label,
      note,
      routeDistance,
      kind,
      // FIX #5: Keep heading from CSV if available
      heading: Number(headers.indexOf("heading") >= 0 ? row[headers.indexOf("heading")] : NaN) as unknown as number | undefined,
    } satisfies Instruction;
  });

  // Ensure no negative distances after import
  const total = route.points.at(-1)?.distance || 0;
  if (imported.some((instruction) => instruction.routeDistance < 0 || instruction.routeDistance > total)) {
    throw new Error("One or more roadbook instructions fall outside the GPX route");
  }

  return {
    ...route,
    instructions: imported.sort((a, b) => a.routeDistance - b.routeDistance),
    quality: calculateQuality(route.points, imported.length),
  };
}
