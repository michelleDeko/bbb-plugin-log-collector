import { strToU8, zipSync } from 'fflate';
import {
  MAX_LINKED_ROOMS, PLUGIN_NAME, PLUGIN_VERSION, STATS_SAMPLE_INTERVAL_MS,
} from '../core/constants';
import {
  ArchiveContent, DisconnectEvent, RoomSnapshot, WebRtcStatsSample,
} from '../core/types';
import { sanitizeUrl } from './redact';

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

/** Where a breakout room goes in the archive. */
interface BreakoutPlace {
  room: RoomSnapshot;
  folder: string;
  title: string;
  // Prefix for the room's pseudonyms: every tab numbers its aliases on its
  // own, so "[ip-1]" in a breakout room is not "[ip-1]" in the main room.
  aliasScope: string;
}

const ALIAS_PATTERN = /\[(participant|ip)-(\d+)\]/g;

const scopeAliases = (text: string, scope?: string): string => (
  scope ? text.replace(ALIAS_PATTERN, `[$1-${scope}-$2]`) : text
);

const sequenceOf = (room: RoomSnapshot): string | undefined => {
  const sequence = room.breakout?.sequence;
  return Number.isInteger(sequence) && (sequence as number) >= 0 ? String(sequence) : undefined;
};

function placeBreakouts(breakouts: RoomSnapshot[]): BreakoutPlace[] {
  const visits = new Map<string, number>();
  return breakouts.map((room) => {
    const key = sequenceOf(room) ?? 'unknown';
    const visit = (visits.get(key) ?? 0) + 1;
    visits.set(key, visit);
    // A room joined twice (left and joined again) is two pages.
    const suffix = visit > 1 ? `-visit-${visit}` : '';
    return {
      room,
      folder: `breakout-room-${key}${suffix}`,
      title: `Breakout room ${key}${visit > 1 ? `, visit ${visit}` : ''}`,
      aliasScope: `room${key}${visit > 1 ? `v${visit}` : ''}`,
    };
  });
}

function roomTitle(room: RoomSnapshot, unidentified?: boolean): string {
  if (room.breakout) {
    const sequence = sequenceOf(room);
    return sequence ? `Breakout room ${sequence}` : 'Breakout room';
  }
  return unidentified ? 'This room (meeting data not loaded yet)' : 'Main room';
}

/** The room of the tab the download was made in. */
function exportedIn(content: ArchiveContent, places: BreakoutPlace[]): string {
  const place = places.find((p) => p.room.instanceId === content.exportedFrom);
  return place ? place.title : roomTitle(content.root, content.unidentified);
}

function captureEnd(room: RoomSnapshot): string {
  return room.closedAt ?? room.updatedAt;
}

function buildMeetingInfo(room: RoomSnapshot): Record<string, unknown> {
  return {
    meetingId: room.meta.meetingId,
    meetingName: room.meta.meetingName,
    breakoutRoom: room.breakout
      ? { sequence: room.breakout.sequence, parentMeetingId: room.breakout.parentMeetingId }
      : undefined,
  };
}

function buildCaptureInfo(room: RoomSnapshot): Record<string, unknown> {
  return {
    startedAt: room.startedAt,
    updatedAt: room.updatedAt,
    tabClosedAt: room.closedAt,
    logEntries: room.logs.length,
    droppedLogEntries: room.droppedLogs,
    connectionEvents: room.events.length,
    webrtcStatsSamples: room.stats.length,
    droppedWebrtcStatsSamples: room.droppedStats,
  };
}

function buildSessionInfo(content: ArchiveContent, places: BreakoutPlace[], exportedAt: string): string {
  const { root } = content;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return JSON.stringify({
    plugin: { name: PLUGIN_NAME, version: PLUGIN_VERSION },
    capture: { ...buildCaptureInfo(root), exportedAt, exportedIn: exportedIn(content, places) },
    meeting: buildMeetingInfo(root),
    user: {
      userId: root.meta.userId,
      name: root.meta.userName,
      role: root.meta.userRole,
    },
    breakoutRooms: places.map((place) => ({
      folder: `${place.folder}/`,
      meetingId: place.room.meta.meetingId,
      sequence: place.room.breakout?.sequence,
      startedAt: place.room.startedAt,
      updatedAt: place.room.updatedAt,
      tabClosedAt: place.room.closedAt,
    })),
    droppedBreakoutRooms: content.droppedBreakouts || undefined,
    mainRoomMissing: content.mainRoomMissing || undefined,
    browser: {
      userAgent: navigator.userAgent,
      language: navigator.language,
      platform: navigator.platform,
      hardwareConcurrency: navigator.hardwareConcurrency,
      online: navigator.onLine,
      visibility: document.visibilityState,
      screen: { width: window.screen.width, height: window.screen.height },
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      connection: connection ? {
        effectiveType: connection.effectiveType,
        downlinkMbps: connection.downlink,
        rttMs: connection.rtt,
      } : undefined,
    },
    page: sanitizeUrl(window.location.href),
  }, null, 2);
}

function buildBreakoutSessionInfo(place: BreakoutPlace): string {
  const { room } = place;
  return JSON.stringify({
    capture: buildCaptureInfo(room),
    meeting: buildMeetingInfo(room),
    user: {
      userId: room.meta.userId,
      name: room.meta.userName,
      role: room.meta.userRole,
    },
    pseudonyms: `participants and IP addresses as [participant-${place.aliasScope}-N] and [ip-${place.aliasScope}-N]`,
  }, null, 2);
}

function buildConsoleLog(room: RoomSnapshot, scope?: string): string {
  const header = room.droppedLogs > 0
    ? `# ${room.droppedLogs} older entries were dropped (buffer limit)\n`
    : '';
  const lines = room.logs.map((entry) => (
    `[${entry.ts}] ${entry.level.toUpperCase().padStart(5)} ${scopeAliases(entry.text, scope)}`
  ));
  return `${header}${lines.join('\n')}\n`;
}

function scopeEvent(event: DisconnectEvent, scope?: string): DisconnectEvent {
  return scope ? { ...event, detail: scopeAliases(event.detail, scope) } : event;
}

function buildEventsNdjson(room: RoomSnapshot, scope?: string): string {
  return `${room.events.map((event) => JSON.stringify(scopeEvent(event, scope))).join('\n')}\n`;
}

function buildStatsNdjson(room: RoomSnapshot): string {
  return `${room.stats.map((sample) => JSON.stringify(sample)).join('\n')}\n`;
}

function worst(
  rows: WebRtcStatsSample[],
  label: string,
  unit: string,
  pick: (row: WebRtcStatsSample) => number | undefined,
): string | undefined {
  let result: number | undefined;
  rows.forEach((row) => {
    const value = pick(row);
    if (value !== undefined && (result === undefined || value > result)) result = value;
  });
  return result === undefined ? undefined : `${label} ${result} ${unit}`;
}

function buildStatsSummary(room: RoomSnapshot, statsFile: string): string[] {
  const samples = room.stats;
  if (samples.length === 0) {
    return ['No WebRTC quality samples: no media connection was open, or sampling is switched off.'];
  }

  const byPeer = new Map<string, WebRtcStatsSample[]>();
  samples.forEach((sample) => {
    const rows = byPeer.get(sample.pc) ?? [];
    rows.push(sample);
    byPeer.set(sample.pc, rows);
  });

  const dropped = room.droppedStats;
  const lines = [
    `WebRTC connection quality, worst values per connection (sampled every ${STATS_SAMPLE_INTERVAL_MS / 1000} s,`
      + ` timeline in ${statsFile}${dropped > 0 ? ', older samples dropped' : ''}):`,
  ];
  byPeer.forEach((rows, peer) => {
    const paths = Array.from(new Set(rows.map((row) => row.path).filter(Boolean)));
    const values = [
      worst(rows, 'RTT', 'ms', (row) => row.rttMs),
      worst(rows, 'audio loss in', '%', (row) => row.audio?.inLossPct),
      worst(rows, 'audio loss out', '%', (row) => row.audio?.outLossPct),
      worst(rows, 'audio jitter', 'ms', (row) => row.audio?.inJitterMs),
      worst(rows, 'audio concealed', '%', (row) => row.audio?.concealedPct),
      worst(rows, 'video loss in', '%', (row) => row.video?.inLossPct),
      worst(rows, 'video loss out', '%', (row) => row.video?.outLossPct),
    ].filter(Boolean);
    lines.push(`  ${peer} (${rows[0].ts} .. ${rows[rows.length - 1].ts})`);
    lines.push(`    path: ${paths.length > 0 ? paths.join(', ') : 'unknown'}`);
    lines.push(`    ${values.length > 0 ? values.join(', ') : 'no measurements'}`);
  });
  return lines;
}

const eventLine = (event: DisconnectEvent, scope?: string): string => (
  `  [${event.ts}] ${event.category}${event.code ? ` (${event.code})` : ''}: ${scopeAliases(event.detail, scope)}`
);

/** The summary section of one room; `folder` is set for breakout rooms. */
function buildRoomSummary(room: RoomSnapshot, folder?: string, scope?: string): string[] {
  const { events } = room;
  const alerting = events.filter((event) => event.alerting);
  const prefix = folder ? `${folder}/` : '';

  const lines: string[] = [
    `Capture window: ${room.startedAt} .. ${captureEnd(room)}${room.closedAt ? ' (tab closed)' : ''}`,
    `Console entries: ${room.logs.length} (dropped: ${room.droppedLogs})`,
    `Connection events: ${events.length}, of which disconnect indications: ${alerting.length}`,
    '',
  ];

  if (alerting.length === 0) {
    lines.push('No disconnect was detected by the client during the capture window.');
  } else {
    lines.push(`Detected disconnect indications (see ${prefix}events.ndjson for the full timeline):`);
    alerting.forEach((event) => lines.push(eventLine(event, scope)));
  }

  const { sessionEnd } = room;
  if (sessionEnd) {
    lines.push('');
    lines.push(`Session ended deliberately at ${sessionEnd.ts}: ${sessionEnd.reason}.`);
  }
  const expected = events.filter((event) => event.expected);
  if (expected.length > 0) {
    lines.push('Not counted as disconnects (expected with the session end):');
    expected.forEach((event) => lines.push(eventLine(event, scope)));
  }
  lines.push('');
  lines.push(...buildStatsSummary(room, `${prefix}webrtc-stats.ndjson`));
  return lines;
}

const heading = (text: string): string[] => [text, '-'.repeat(text.length)];

function buildSummary(content: ArchiveContent, places: BreakoutPlace[]): string {
  const { root } = content;
  const lines: string[] = [
    'BigBlueButton client log collection - summary',
    '==============================================',
    '',
  ];

  if (content.mainRoomMissing) {
    lines.push(`Downloaded in ${roomTitle(root).toLowerCase()}. The main room tab did not answer, so`);
    lines.push('this archive contains this breakout room only.');
    lines.push('');
  } else if (content.exportedFrom !== root.instanceId) {
    lines.push(`Downloaded in ${exportedIn(content, places).toLowerCase()}; the main room data came from its open tab.`);
    lines.push('');
  }

  lines.push(...heading(roomTitle(root, content.unidentified)));
  lines.push(...buildRoomSummary(root));

  if (places.length > 0 || content.droppedBreakouts > 0) {
    lines.push('');
    lines.push(`Breakout rooms joined from the main room: ${places.length}. Each has its own folder`);
    lines.push('with the same files; pseudonyms there carry the room, e.g. [ip-room1-2].');
    if (content.droppedBreakouts > 0) {
      lines.push(`${content.droppedBreakouts} older breakout room(s) were left out (at most ${MAX_LINKED_ROOMS} are kept).`);
    }
    places.forEach((place) => {
      lines.push('');
      lines.push(...heading(`${place.title} - ${place.folder}/`));
      lines.push(...buildRoomSummary(place.room, place.folder, place.aliasScope));
    });
  }

  lines.push('');
  lines.push('Files in this archive:');
  lines.push('  browser-console.log  full captured browser console output');
  lines.push('  events.ndjson        classified connection/error events, one JSON per line');
  lines.push('  webrtc-stats.ndjson  connection quality samples, one JSON per line');
  lines.push('  session-info.json    browser, meeting and capture metadata');
  if (places.length > 0) {
    lines.push('  breakout-room-N/     the same files for each breakout room joined from the main room');
  }
  lines.push('');
  lines.push('Note: secrets are redacted, IP addresses replaced with aliases ([ip-1], ...)');
  lines.push('and other participants\' names/ids pseudonymized on a best-effort basis');
  lines.push('before anything is stored.');
  return `${lines.join('\n')}\n`;
}

/** Build the diagnostics ZIP fully client-side and hand it to the browser as a download. */
export function exportLogsAsZip(content: ArchiveContent): void {
  const { root } = content;
  const exportedAt = new Date().toISOString();
  const places = placeBreakouts(content.breakouts);

  const files: Record<string, Uint8Array> = {
    'browser-console.log': strToU8(buildConsoleLog(root)),
    'events.ndjson': strToU8(buildEventsNdjson(root)),
    'webrtc-stats.ndjson': strToU8(buildStatsNdjson(root)),
    'session-info.json': strToU8(buildSessionInfo(content, places, exportedAt)),
    'summary.txt': strToU8(buildSummary(content, places)),
  };
  places.forEach((place) => {
    const { room, folder, aliasScope } = place;
    files[`${folder}/browser-console.log`] = strToU8(buildConsoleLog(room, aliasScope));
    files[`${folder}/events.ndjson`] = strToU8(buildEventsNdjson(room, aliasScope));
    files[`${folder}/webrtc-stats.ndjson`] = strToU8(buildStatsNdjson(room));
    files[`${folder}/session-info.json`] = strToU8(buildBreakoutSessionInfo(place));
  });
  const zipped = zipSync(files, { level: 6 });

  const stamp = exportedAt.replace(/[:.]/g, '-').slice(0, 19);
  const blob = new Blob([zipped as unknown as BlobPart], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `bbb-client-logs_${stamp}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
