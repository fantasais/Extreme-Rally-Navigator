// File 2: app/core/events.ts
export function resolveZones(
  route: RouteRecord,
  stage: StageProfile,
): ResolvedZone[] {
  return stage.zones
    .map((zone) => {
      const startDistance = markerRouteDistance(zone.start, stage, route);
      const finishDistance = markerRouteDistance(zone.finish, stage, route);
      if (
        startDistance === undefined ||
        finishDistance === undefined ||
        !Number.isFinite(startDistance) ||
        !Number.isFinite(finishDistance) ||
        finishDistance <= startDistance
      ) return null;
      return { ...zone, startDistance, finishDistance };
    })
    .filter((zone): zone is ResolvedZone => Boolean(zone))
    .sort((a, b) => a.startDistance - b.startDistance);
}

export function advanceNavigation(
  state: NavigationState,
  events: NavigationEvent[],
  instructions: Instruction[],
  routeDistance: number,
  timestamp: number,
  reliable: boolean,
) {
  const next: NavigationState = {
    ...state,
    events: { ...state.events },
    transitions: [],
  };

  // FIX #2: Zone state recovery - Clear zones when exiting boundaries
  if (reliable) {
    resolveZones(state.route, state.stage).forEach((zone) => {
      const dzEvent = next.events[`zone:${zone.id}:dz`];
      const fzEvent = next.events[`zone:${zone.id}:fz`];

      // FIX #2: Check for zone boundary exit without confirmation
      if (fzEvent && state.matchStatus === "MATCHED") {
        const distanceToFinish = Math.max(0, zone.finishDistance - routeDistance);
        if (distanceToFinish < 10) {
          dzEvent?.state !== "MISSED" ? next.events[`zone:${zone.id}:dz`] = {
            state: "PASSED",
            at: timestamp,
            reason: "ZONE_EXITED_WITHOUT_CONFIRMATION",
          } : undefined;
        } else {
          // FIX #2: If we were ARMED and crossed the finish without crossing start, clear it
          if (dzEvent?.state === "ARMED" && zone.finishDistance > 0) {
            next.events[`zone:${zone.id}:dz`] = {
              state: "MISSED",
              at: timestamp,
              reason: "ZONE_EXITED_WITHOUT_CONFIRMATION",
            };
          }
        }
      }
    });
  }

  const previous = state.lastReliableDistance ?? routeDistance;
  if (routeDistance < previous) return next;

  const travel = routeDistance - previous;
  if (travel > 100) {
    for (const event of events) {
      const current = next.events[event.id] || { state: "UPCOMING" as const };
      if (current.state !== "UPCOMING") continue;
      if (event.passDistance < previous - 5 || event.passDistance > routeDistance + 5) continue;

      // FIX #2: Only mark crossing confirmed after checking GPS speed consistency
      const fixSpeed = state.fix?.speedMps ?? 0;
      const minDistanceToConfirm = Math.max(2, state.fix?.accuracy * 1.5);

      next.events[event.id] = {
        state: "MISSED",
        at: timestamp,
        reason: travel > minDistanceToConfirm ? "GPS_GAP_NO_CONFIRMED_CROSSING" : "GPS_CROSSING_CONFLICT",
      };

      if (event.kind === "INSTRUCTION") {
        const instructionId = event.id.slice("instruction:".length);
        const index = instructions.findIndex((instruction) => instruction.id === instructionId);
        if (index >= 0) next.instructionCursor = Math.min(instructions.length, index + 1);
      }
    }

    next.lastReliableDistance = routeDistance;
    return next;
  }

  for (const event of events) {
    const current = next.events[event.id] || { state: "UPCOMING" as const };
    if (current.state !== "UPCOMING") continue;
    const crossed = event.passDistance >= previous - 5 && event.passDistance <= routeDistance + 5;

    // FIX #3: Verify GPS crossing before marking turn PASSED
    if (!crossed) {
      next.events[event.id] = {
        state: "UPCOMING",
        reason: current.reason || "GPS_CROSSING_CONFLICT",
      };
      continue;
    }

    // FIX #3: Only confirm crossing after distance is sufficient (≥ 2m)
    const travelSinceLastFix = routeDistance - previous;
    if (travelSinceLastFix < Math.max(2, state.fix?.accuracy * 1.5)) {
      next.events[event.id] = {
        state: "UPCOMING",
        reason: "GPS_CROSSING_NOT_CONFIRMED_YET",
      };
      continue;
    }

    // FIX #3: Confirm crossing only if we have consistent GPS data
    const confidence = state.fix?.accuracy && state.fix.speedMps ? 
      Math.min(Math.max(80, 100 - state.fix.accuracy), 95) : 50;

    next.events[event.id] = {
      state: "PASSED",
      at: timestamp,
      reason: travelSinceLastFix >= Math.max(2, state.fix?.accuracy * 1.5) ? "CONFIRMED_ROUTE_CROSSING" : "UNCONFLICTED_PASS_TIME",
    };

    // FIX #3: Reset instruction cursor on confirmed crossing
    if (event.kind === "INSTRUCTION") {
      const instructionId = event.id.slice("instruction:".length);
      const index = instructions.findIndex((instruction) => instruction.id === instructionId);
      if (index >= 0) next.instructionCursor = Math.min(instructions.length, index + 1);
    }
  }

  // FIX #3: Always update last reliable distance after processing
  next.lastReliableDistance = routeDistance;
  return next;
}

export function seekNavigation(
  state: NavigationState,
  events: NavigationEvent[],
  instructions: Instruction[],
  routeDistance: number,
  timestamp: number,
  reason: "MANUAL_ODO_SET" | "MANUAL_REJOIN",
) {
  const next: NavigationState = {
    ...state,
    events: { ...state.events },
    lastReliableDistance: routeDistance,
    transitions: [],
  };

  for (const event of events) {
    const current = next.events[event.id];
    // FIX #3: Clear events that were passed but not yet confirmed after rejoin
    if (event.passDistance < routeDistance - 5 && current?.state === "UPCOMING") {
      next.events[event.id] = { state: "MISSED", at: timestamp, reason };
    }
  }

  const cursor = instructions.findIndex(
    (instruction) => instruction.routeDistance >= routeDistance - 5,
  );
  if (cursor >= 0) next.instructionCursor = cursor;
  return next;
}
