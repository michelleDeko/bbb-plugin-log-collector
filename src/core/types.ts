export type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'trace';

export interface LogEntry {
  ts: string;
  level: LogLevel;
  text: string;
  logCode?: string;
}

export type EventCategory =
  | 'audio'
  | 'meeting'
  | 'webrtc'
  | 'websocket'
  | 'network'
  | 'js-error'
  | 'quality'
  | 'context';

export interface DisconnectEvent {
  ts: string;
  category: EventCategory;
  // Alerting events indicate a disconnect the user should be told about;
  // non-alerting ones are context for the timeline (joins, quality warnings, ...).
  alerting: boolean;
  code?: string;
  detail: string;
  // Set on a would-be alert that came with a deliberate session end (meeting
  // ended, user removed, ...): why it does not count as a disconnect.
  expected?: string;
}

/** Quality of one media kind (audio or video) over the last sampling interval. */
export interface MediaQuality {
  inKbps?: number;
  inLossPct?: number;
  inJitterMs?: number;
  // Audio only: share of the played-out audio the browser had to fill in
  // because packets were missing or late - audible as dropouts.
  concealedPct?: number;
  outKbps?: number;
  // What the receiving side reports back about the media we send (RTCP).
  outLossPct?: number;
  outJitterMs?: number;
  outRttMs?: number;
}

/** One getStats() sample of one RTCPeerConnection. */
export interface WebRtcStatsSample {
  ts: string;
  pc: string;
  state: string;
  // Candidate types of the selected ICE pair, e.g. "relay udp (TURN over
  // tls) -> host" - never addresses or ports.
  path?: string;
  rttMs?: number;
  // The browser's estimate of the bandwidth available for sending; only
  // while video is sent (with audio alone the estimate is unbounded).
  availableOutKbps?: number;
  audio?: MediaQuality;
  video?: MediaQuality;
}

export interface SessionMeta {
  meetingId?: string;
  meetingName?: string;
  userId?: string;
  userName?: string;
  userRole?: string;
}

/** Set on the data of a breakout room tab; either field may be unknown. */
export interface BreakoutInfo {
  sequence?: number;
  parentMeetingId?: string;
}

/** Everything one tab captured, as it goes into the archive or to another tab. */
export interface RoomSnapshot {
  // Random id of the page the data comes from: a breakout room joined twice
  // is two pages.
  instanceId: string;
  meta: SessionMeta;
  breakout?: BreakoutInfo;
  startedAt: string;
  // When the data was last brought up to date.
  updatedAt: string;
  // A breakout room tab that was closed (or navigated away).
  closedAt?: string;
  logs: LogEntry[];
  droppedLogs: number;
  events: DisconnectEvent[];
  stats: WebRtcStatsSample[];
  droppedStats: number;
  sessionEnd?: { ts: string; reason: string };
}

/** What one archive contains: a main room and the breakout rooms joined from it. */
export interface ArchiveContent {
  // The main room, or the exporting breakout room itself if the main room
  // tab could not be reached.
  root: RoomSnapshot;
  breakouts: RoomSnapshot[];
  // Breakout rooms left out because MAX_LINKED_ROOMS was reached.
  droppedBreakouts: number;
  // Exported in a breakout room tab whose main room tab did not answer.
  mainRoomMissing: boolean;
  // Instance id of the tab the download was made in.
  exportedFrom: string;
  // Exported before the tab knew its meeting (data still loading).
  unidentified?: boolean;
}

export interface PluginSettingsShape {
  maxLogEntries?: number;
  showDisconnectPanel?: boolean;
  collectWebRtcStats?: boolean;
}

export interface PluginRootProps {
  pluginUuid: string;
  pluginName: string;
}
