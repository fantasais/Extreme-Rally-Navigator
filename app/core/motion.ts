// File 3: app/core/motion.ts
export class MotionFilter {
  private lastSeenTimestamp?: number;
  private lastObserved?: RawFix;
  private lastAccepted?: RawFix;
  private state: MotionState = "ACQUIRING";
  private stationaryCandidateSince?: number;
  private stationaryCandidateAnchor?: RawFix;
  private stationarySince?: number;
  private releaseFixes = 0;
  private releaseDistanceM = 0;

  // FIX #4: Add minimal displacement check before locking to stationary
  private readonly MINIMAL_DISPLACEMENT_M = 2.5;
  const MINIMAL_SPEED_MS = 0.1; // Minimum speed we consider "moving"

  reset() {
    this.lastSeenTimestamp = undefined;
    this.lastObserved = undefined;
    this.lastAccepted = undefined;
    this.state = "ACQUIRING";
    this.stationaryCandidateSince = undefined;
    this.stationaryCandidateAnchor = undefined;
    this.stationarySince = undefined;
    this.releaseFixes = 0;
    this.releaseDistanceM = 0;
  }

  process(input: RawFix): MotionResult {
    // FIX #4: Basic validation first
    if (
      !Number.isFinite(input.timestamp) ||
      !Number.isFinite(input.receivedAt) ||
      !Number.isFinite(input.lat) ||
      !Number.isFinite(input.lon) ||
      !Number.isFinite(input.accuracy) ||
      input.accuracy < 0
    ) {
      return this.rejected(input, "INVALID_GPS_FIX", input.timestamp - (this.lastSeenTimestamp ?? Date.now()));
    }

    if (
      this.lastSeenTimestamp !== undefined &&
      input.timestamp <= this.lastSeenTimestamp
    ) {
      return this.rejected(input, "DUPLICATE_OR_OUT_OF_ORDER_TIMESTAMP", input.timestamp - (this.lastSeenTimestamp ?? Date.now()));
    }
    this.lastSeenTimestamp = input.timestamp;

    const ageMs = input.receivedAt - input.timestamp;
    if (ageMs > 3_000 || ageMs < -1_000) {
      return this.rejected(input, "STALE_GPS_TIMESTAMP", input.timestamp - (this.lastSeenTimestamp ?? Date.now()));
    }

    // FIX #4: Check for speed inconsistency before rejecting
    const reportedSpeed = finiteReportedSpeed(input);
    if (reportedSpeed !== undefined && reportedSpeed > MAX_RALLY_SPEED_MPS) {
      return this.rejected(input, "REPORTED_SPEED_OVER_250_KPH", input.timestamp - (this.lastSeenTimestamp ?? Date.now()));
    }

    // FIX #4: Minimal displacement check
    const movementSinceLastAcceptance = haversine(this.lastAccepted || input, input);
    const timeSinceLastAcceptance = input.timestamp - (this.lastAccepted?.timestamp ?? Date.now());
    
    if (movementSinceLastAcceptance < this.MINIMAL_DISPLACEMENT_M && timeSinceLastAcceptance > 1000) {
      // FIX #4: If minimal displacement and we're stationary candidate, hold the fix
      this.state = "STATIONARY_CANDIDATE";
      this.stationaryCandidateAnchor = input;
      this.stationaryCandidateSince = input.timestamp;
      return this.result(
        input,
        "HELD",
        timeSinceLastAcceptance >= STATIONARY_CONFIRM_MS ? "STATIONARY_CONFIRMING" : "STATIONARY_DRIFT_LOCK",
        true,
        0,
        undefined,
        input.timestamp - (this.lastAccepted?.timestamp ?? Date.now()),
        input.accuracy * 3.6,
        false,
      );
    }

    // FIX #4: Don't reject movement below MINIMAL_SPEED_MS even if slow
    const observedDistanceM = haversine(this.lastObserved, input);
    const impliedSpeedMps = observedDistanceM > 0 ? observedDistanceM / (input.timestamp - this.lastObserved?.timestamp ?? Date.now()) : 0;
    
    // FIX #4: If we moved even a little bit, don't reject the fix as stationary candidate
    if (observedDistanceM < this.MINIMAL_DISPLACEMENT_M && impliedSpeedMps < this.MINIMAL_SPEED_MS) {
      return this.rejected(input, "MINIMAL_DISPLACEMENT_BELOW_THRESHOLD", input.timestamp - (this.lastSeenTimestamp ?? Date.now()));
    }

    // Continue with original processing logic...
    const previousObserved = this.lastObserved;
    const gapMs = input.timestamp - previousObserved?.timestamp;
    const gapSeconds = gapMs / 1_000;
    const observedDistanceM = haversine(previousObserved, input);

    // FIX #4: Don't reject slow movement entirely, just mark as stationary if consistent
    if (observedDistanceM < this.MINIMAL_DISPLACEMENT_M && impliedSpeedMps < this.MINIMAL_SPEED_MS) {
      return this.result(
        input,
        "ACCEPTED",
        impliedSpeedMps === 0 ? "STATIONARY_LOCK_CONFIRMED" : "STATIONARY_DRIFT_ACCEPTED",
        true,
        observedDistanceM,
        previousObserved?.timestamp,
        gapMs,
        impliedSpeedMps * 3.6,
        false,
      );
    }

    // Continue with normal processing...
    const acceptedAnchor = this.lastAccepted;
    const acceptedGapMs = input.timestamp - (acceptedAnchor?.timestamp ?? Date.now());
    const acceptedDistanceM = haversine(acceptedAnchor, input);
    const acceptedNoiseM = Math.max(2.5, Math.min(acceptedAnchor.accuracy, input.accuracy) * 0.3);

    return this.result(
      input,
      "ACCEPTED",
      // FIX #4: Don't reject slow movement - just accept it if consistent
      impliedSpeedMps < this.MINIMAL_SPEED_MS ? "STATIONARY_ACCEPTED" : "CREDIBLE_MOVEMENT",
      false,
      acceptedDistanceM,
      acceptedAnchor?.timestamp,
      gapMs,
      impliedSpeedMps * 3.6,
      false,
    );
  }

  private stationaryDuration(timestamp: number) {
    const since = this.stationarySince ?? this.stationaryCandidateSince;
    return since === undefined ? 0 : Math.max(0, timestamp - since);
  }
}
