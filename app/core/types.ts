export type Point = {
  lat: number;
  lon: number;
  ele?: number;
  distance: number;
  segment?: number;
};

export type InstructionKind =
  | "ROADBOOK"
  | "START"
  | "FINISH"
  | "STOP"
  | "DZ"
  | "FZ";

export type Instruction = {
  id: string;
  stageId?: string;
  number: string;
  label: string;
  note: string;
  routeDistance: number;
  kind: InstructionKind;
  heading?: number;
  direction?: "LEFT" | "RIGHT";
  severity?: TurnCall["severity"];
};

export type RouteQuality = {
  pointCount: number;
  instructionCount: number;
  totalDistance: number;
  medianGap: number;
  p95Gap: number;
  maximumGap: number;
  gapsOver140m: number;
  lowConfidenceDistance: number;
};

export type RouteRecord = {
  id: string;
  contentHash: string;
  name: string;
  direction: "FORWARD" | "REVERSE";
  sourceRouteId?: string;
  importedAt: number;
  points: Point[];
  instructions: Instruction[];
  quality: RouteQuality;
};

export type MarkerMode = "ROUTE_KM" | "STAGE_KM" | "INSTRUCTION";

export type PositionMarker = {
  mode: MarkerMode;
  value: number | string;
};

export type ZoneDefinition = {
  id: string;
  name: string;
  start: PositionMarker;
  finish: PositionMarker;
  speedLimitKph: number;
  officialDistanceKm?: number;
};

export type StageProfile = {
  id: string;
  name: string;
  officialStart: string;
  startRouteKm: number;
  finishRouteKm?: number;
  startOdoKm: number;
  startInstructionId?: string;
  zones: ZoneDefinition[];
  reviewRequired?: boolean;
};

export type RouteConfig = {
  routeId: string;
  selectedStageId: string;
  stages: StageProfile[];
};

export type TurnCall = {
  id: string;
  distance: number;
  passDistance: number;
  direction: "LEFT" | "RIGHT";
  severity: "GENTLE" | "MEDIUM" | "SHARP" | "HAIRPIN";
  angle: number;
  source: "TRACK" | "WAYPOINT" | "SPARSE_VERTEX" | "PACENOTE";
  confidence: "HIGH" | "MEDIUM" | "LOW";
};

export type RawFix = {
  timestamp: number;
  receivedAt: number;
  lat: number;
  lon: number;
  accuracy: number;
  speedMps: number;
  reportedSpeedMps?: number;
  heading?: number;
};

export type MotionState =
  | "ACQUIRING"
  | "MOVING"
  | "STATIONARY_CANDIDATE"
  | "STATIONARY";

export type FixDecision = "ACCEPTED" | "HELD" | "REJECTED";

export type MatchStatus =
  | "ACQUIRING"
  | "MATCHED"
  | "UNCERTAIN"
  | "OFF_ROUTE"
  | "REJOIN_CONFIRMATION"
  | "GPS_STALE";

export type MatchResult = {
  status: MatchStatus;
  routeDistance: number;
  segment: number;
  offset: number;
  nearestRouteDistance: number;
  nearestSegment: number;
  nearestOffset: number;
  reliable: boolean;
  ambiguous: boolean;
  rejoinDistance?: number;
  recoveryBearing?: number;
  reason: string;
};

export type MatcherSnapshot = {
  routeDistance: number;
  segment: number;
  status: MatchStatus;
  lastFix?: RawFix;
  departureCount: number;
  recoveryCount: number;
  rejoinCount: number;
  rejoinCandidateDistance?: number;
};

export type EventKind = "TURN" | "INSTRUCTION" | "DZ" | "FZ";
export type EventState = "BEFORE_START" | "UPCOMING" | "PASSED" | "MISSED";

export type NavigationEvent = {
  id: string;
  kind: EventKind;
  distance: number;
  passDistance: number;
  leadDistance: number;
  label: string;
  zoneId?: string;
};

export type NavigationEventProgress = {
  state: EventState;
  at?: number;
  reason?: string;
};

export type NavigationState = {
  events: Record<string, NavigationEventProgress>;
  lastReliableDistance?: number;
  lastReliableTimestamp?: number;
  instructionCursor: number;
  initialised: boolean;
  transitions: string[];
};

export type RunStatus = "RUNNING" | "FINISHED" | "RECOVERED";

export type RunMetadata = {
  id: string;
  routeId: string;
  routeName: string;
  routeHash: string;
  stageId: string;
  stageName: string;
  appVersion: string;
  buildId: string;
  startedAt: number;
  finishedAt?: number;
  status: RunStatus;
  configuration: StageProfile;
  summary?: RunSummary;
};

export type RunSummary = {
  elapsedSeconds: number;
  actualDistanceM: number;
  routeDistanceM: number;
  averageSpeedKph: number;
  topSpeedKph: number;
};

export type RunLogEntry = {
  runId: string;
  sequence: number;
  timestamp: number;
  receivedAt: number;
  latitude: number;
  longitude: number;
  accuracyM: number;
  rawSpeedKph: number;
  displaySpeedKph: number;
  headingDeg?: number;
  motionState: MotionState;
  fixDecision: FixDecision;
  fixReason: string;
  interFixGapMs?: number;
  impliedSpeedKph?: number;
  stationaryDurationMs: number;
  matchStatus: MatchStatus;
  matchReason: string;
  routeDistanceM: number;
  stageOdoM: number;
  actualDistanceM: number;
  offRouteM: number;
  segment: number;
  nearestRouteDistanceM: number;
  routeReliable: boolean;
  routeAmbiguous: boolean;
  upcomingTurnId?: string;
  upcomingTurnLabel?: string;
  upcomingTurnDistanceM?: number;
  upcomingTurnSource?: string;
  upcomingTurnConfidence?: string;
  nextInstructionId?: string;
  nextInstructionLabel?: string;
  nextInstructionDistanceM?: number;
  activeZoneId?: string;
  activeZoneState?: string;
  zoneElapsedS?: number;
  zoneDistanceRemainingM?: number;
  eventTransitions: string;
  pageVisibility: string;
  wakeLockState: string;
};

export type StoredRunFix = RunLogEntry & { id?: number };

export type RecceStatus = "RECORDING" | "PAUSED" | "FINISHED";

export type RecceMarkerKind =
  | "START"
  | "TURN"
  | "CAUTION"
  | "CREST"
  | "JUNCTION"
  | "DZ"
  | "FZ"
  | "FINISH"
  | "NOTE";

export type RecceMarker = {
  id: string;
  number: string;
  kind: RecceMarkerKind;
  label: string;
  note: string;
  timestamp: number;
  lat: number;
  lon: number;
  accuracyM: number;
  distanceM: number;
  direction?: "LEFT" | "RIGHT";
  severity?: TurnCall["severity"];
};

export type RecceSession = {
  id: string;
  name: string;
  appVersion: string;
  buildId: string;
  status: RecceStatus;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  acceptedDistanceM: number;
  observedFixCount: number;
  acceptedFixCount: number;
  segmentCount: number;
  markers: RecceMarker[];
  savedRouteId?: string;
};

export type RecceFix = {
  sessionId: string;
  sequence: number;
  segment: number;
  timestamp: number;
  receivedAt: number;
  latitude: number;
  longitude: number;
  altitudeM?: number;
  accuracyM: number;
  speedKph: number;
  headingDeg?: number;
  motionState: MotionState;
  fixDecision: FixDecision;
  fixReason: string;
  interFixGapMs?: number;
  impliedSpeedKph?: number;
  distanceDeltaM: number;
};

export type StoredRecceFix = RecceFix & { id?: number };

