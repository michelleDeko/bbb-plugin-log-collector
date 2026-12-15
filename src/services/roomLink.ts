import {
  LINK_COLLECT_TIMEOUT_MS,
  LINK_FLUSH_INTERVAL_MS,
  LINK_KEEPALIVE_MS,
  LINK_MESSAGE_TAG,
  LINK_PROTOCOL_VERSION,
  MAX_EVENT_ENTRIES,
  MAX_LINKED_ROOMS,
  MAX_STATS_SAMPLES,
} from '../core/constants';
import {
  ArchiveContent,
  BreakoutInfo,
  DisconnectEvent,
  LogEntry,
  RoomSnapshot,
  SessionMeta,
  WebRtcStatsSample,
} from '../core/types';
import { DisconnectDetector } from './disconnectDetector';
import { RingBuffer } from './logBuffer';

/** The parts of the capture core a room link reads. */
export interface CapturedData {
  startedAt: string;
  logs: RingBuffer<LogEntry>;
  events: RingBuffer<DisconnectEvent>;
  detector: DisconnectDetector;
  stats: { samples: RingBuffer<WebRtcStatsSample> };
}

/** Who this tab is, taken from the BBB client's meeting and user data. */
export interface RoomIdentity {
  meetingId: string;
  userId: string;
  meta: SessionMeta;
  // Set in a breakout room tab. BBB joins the user to a breakout room as a
  // new user whose external id is "<main room userId>-<sequence>";
  // parentUserId is missing if the data does not follow that scheme, and
  // the tab then cannot be linked.
  breakout?: BreakoutInfo & { parentUserId?: string };
}

interface RoomKey {
  meetingId: string;
  userId: string;
}

interface RoomUpdate {
  updatedAt: string;
  logs: LogEntry[];
  droppedLogs: number;
  // The breakout room tab's own buffer size: the copy drops what it drops.
  logLimit: number;
  stats: WebRtcStatsSample[];
  droppedStats: number;
  // The whole timeline, and only when it changed: a session end re-marks
  // earlier events as expected.
  events?: DisconnectEvent[];
  sessionEnd?: { ts: string; reason: string };
}

type LinkMessage =
  // From a main room tab that has no copy of this breakout room tab (it was
  // reloaded): send a snapshot.
  | { kind: 'hello' }
  | { kind: 'snapshot'; parent: RoomKey; room: RoomSnapshot; logLimit: number }
  | { kind: 'append'; parent: RoomKey; instanceId: string; update: RoomUpdate }
  | { kind: 'bye'; parent: RoomKey; instanceId: string; at: string }
  // A download in a breakout room tab asks the main room tab for everything.
  | { kind: 'collect'; parent: RoomKey; requestId: string }
  | { kind: 'collected'; requestId: string; content: ArchiveContent };

interface Envelope {
  tag: string;
  v: number;
  msg: LinkMessage;
}

export interface LinkTransport {
  /** Whether post() can reach a main room tab at all. */
  canPost(): boolean;
  post(envelope: Envelope): void;
  listen(handler: (data: unknown, reply: (envelope: Envelope) => void) => void): void;
}

type Reply = (msg: LinkMessage) => void;

const nowIso = (): string => new Date().toISOString();

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (e) {
    // fall through
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const sameKey = (a: RoomKey, b: RoomKey): boolean => (
  !!a && !!b && a.meetingId === b.meetingId && a.userId === b.userId
);

// Data from another page is checked before it is kept: one malformed
// message must not break every later download.
const isObject = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object'
);
const isString = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): value is number => (
  typeof value === 'number' && Number.isInteger(value) && value >= 0
);

const validLogs = (value: unknown): LogEntry[] => (Array.isArray(value) ? value : [])
  .filter((e) => isObject(e) && isString(e.ts) && isString(e.level) && isString(e.text));
const validEvents = (value: unknown): DisconnectEvent[] => (Array.isArray(value) ? value : [])
  .filter((e) => isObject(e) && isString(e.ts) && isString(e.category) && isString(e.detail))
  .slice(-MAX_EVENT_ENTRIES);
const validStats = (value: unknown): WebRtcStatsSample[] => (Array.isArray(value) ? value : [])
  .filter((s) => isObject(s) && isString(s.ts) && isString(s.pc));
const validSessionEnd = (value: unknown): RoomSnapshot['sessionEnd'] => (
  isObject(value) && isString(value.ts) && isString(value.reason)
    ? { ts: value.ts, reason: value.reason }
    : undefined
);

function validRoom(value: unknown): RoomSnapshot | undefined {
  if (!isObject(value) || !isString(value.instanceId) || !isString(value.startedAt)
    || !isString(value.updatedAt) || !isObject(value.meta)) return undefined;
  const breakout = isObject(value.breakout) ? value.breakout : undefined;
  if (breakout && breakout.sequence !== undefined && !isCount(breakout.sequence)) return undefined;
  const meta = value.meta as Record<string, unknown>;
  const text = (key: string): string | undefined => (isString(meta[key]) ? meta[key] as string : undefined);
  return {
    instanceId: value.instanceId,
    meta: {
      meetingId: text('meetingId'),
      meetingName: text('meetingName'),
      userId: text('userId'),
      userName: text('userName'),
      userRole: text('userRole'),
    },
    breakout: breakout ? {
      sequence: breakout.sequence as number | undefined,
      parentMeetingId: isString(breakout.parentMeetingId) ? breakout.parentMeetingId : undefined,
    } : undefined,
    startedAt: value.startedAt,
    updatedAt: value.updatedAt,
    closedAt: isString(value.closedAt) ? value.closedAt : undefined,
    logs: validLogs(value.logs),
    droppedLogs: isCount(value.droppedLogs) ? value.droppedLogs : 0,
    events: validEvents(value.events),
    stats: validStats(value.stats),
    droppedStats: isCount(value.droppedStats) ? value.droppedStats : 0,
    sessionEnd: validSessionEnd(value.sessionEnd),
  };
}

function validUpdate(value: unknown): RoomUpdate | undefined {
  if (!isObject(value) || !isString(value.updatedAt)) return undefined;
  return {
    updatedAt: value.updatedAt,
    logs: validLogs(value.logs),
    droppedLogs: isCount(value.droppedLogs) ? value.droppedLogs : 0,
    logLimit: isCount(value.logLimit) ? value.logLimit : 0,
    stats: validStats(value.stats),
    droppedStats: isCount(value.droppedStats) ? value.droppedStats : 0,
    events: value.events === undefined ? undefined : validEvents(value.events),
    sessionEnd: validSessionEnd(value.sessionEnd),
  };
}

function validContent(value: unknown): ArchiveContent | undefined {
  if (!isObject(value) || !Array.isArray(value.breakouts)) return undefined;
  const root = validRoom(value.root);
  if (!root) return undefined;
  return {
    root,
    breakouts: value.breakouts.map(validRoom).filter((room): room is RoomSnapshot => !!room),
    droppedBreakouts: isCount(value.droppedBreakouts) ? value.droppedBreakouts : 0,
    mainRoomMissing: false,
    exportedFrom: isString(value.exportedFrom) ? value.exportedFrom : root.instanceId,
  };
}

function isEnvelope(data: unknown): data is Envelope {
  return isObject(data) && data.tag === LINK_MESSAGE_TAG && data.v === LINK_PROTOCOL_VERSION
    && isObject(data.msg) && isString(data.msg.kind);
}

/**
 * Derives the link identity from the meeting and current-user data, or
 * undefined while that data is still loading.
 */
export function identityFrom(
  meeting: {
    meetingId?: string;
    isBreakout?: boolean;
    breakoutPolicies?: { sequence?: number; parentId?: string };
  } | undefined,
  user: { userId?: string; extId?: string } | undefined,
  meta: SessionMeta,
): RoomIdentity | undefined {
  if (!meeting?.meetingId || !user?.userId || typeof meeting.isBreakout !== 'boolean') return undefined;
  const identity: RoomIdentity = { meetingId: meeting.meetingId, userId: user.userId, meta };
  if (!meeting.isBreakout) return identity;

  const rawSequence = Number(meeting.breakoutPolicies?.sequence);
  const sequence = isCount(rawSequence) ? rawSequence : undefined;
  const parentMeetingId = meeting.breakoutPolicies?.parentId || undefined;
  identity.breakout = { sequence, parentMeetingId };
  const suffix = `-${sequence}`;
  const extId = user.extId ?? '';
  if (sequence !== undefined && parentMeetingId && extId.length > suffix.length && extId.endsWith(suffix)) {
    identity.breakout.parentUserId = extId.slice(0, -suffix.length);
  }
  return identity;
}

/** The copy of one breakout room tab's data, kept in the main room tab. */
class LinkedRoom {
  private snapshot: RoomSnapshot;

  private logs: RingBuffer<LogEntry>;

  private stats = new RingBuffer<WebRtcStatsSample>(MAX_STATS_SAMPLES);

  constructor(snapshot: RoomSnapshot, logLimit: number) {
    this.logs = new RingBuffer<LogEntry>(Math.max(logLimit, snapshot.logs.length, 1));
    snapshot.logs.forEach((entry) => this.logs.push(entry));
    snapshot.stats.forEach((sample) => this.stats.push(sample));
    // The rings hold the entries from here on; toSnapshot() rebuilds both.
    this.snapshot = { ...snapshot, logs: [], stats: [] };
  }

  get instanceId(): string {
    return this.snapshot.instanceId;
  }

  get sequence(): number | undefined {
    return this.snapshot.breakout?.sequence;
  }

  get updatedAt(): string {
    return this.snapshot.updatedAt;
  }

  get closedAt(): string | undefined {
    return this.snapshot.closedAt;
  }

  apply(update: RoomUpdate): void {
    if (update.logLimit > 0) this.logs.setCapacity(update.logLimit);
    update.logs.forEach((entry) => this.logs.push(entry));
    update.stats.forEach((sample) => this.stats.push(sample));
    this.snapshot.updatedAt = update.updatedAt;
    this.snapshot.droppedLogs = update.droppedLogs;
    this.snapshot.droppedStats = update.droppedStats;
    this.snapshot.sessionEnd = update.sessionEnd;
    if (update.events) this.snapshot.events = update.events;
  }

  close(at: string): void {
    this.snapshot.closedAt = at;
  }

  toSnapshot(): RoomSnapshot {
    return {
      ...this.snapshot,
      logs: this.logs.toArray(),
      stats: this.stats.toArray(),
    };
  }
}

const META_FIELDS: (keyof SessionMeta)[] = ['meetingName', 'userName', 'userRole'];

const byStart = (a: RoomSnapshot, b: RoomSnapshot): number => (
  a.startedAt < b.startedAt ? -1 : Number(a.startedAt > b.startedAt)
);

/**
 * Joins the plugin instances of a main room tab and the breakout room tabs
 * opened from it, so one download contains all of them.
 *
 * BBB opens every breakout room with window.open() from the main room tab,
 * so the breakout room tab reaches it as window.opener for as long as that
 * tab stays in the meeting (or reloads it). As soon as
 * it knows which main room it belongs to, the breakout room tab sends a
 * snapshot of what it captured, then its new entries every
 * LINK_FLUSH_INTERVAL_MS, and a last batch when the page goes away - BBB
 * closes breakout room tabs 20 s after the room ended. The main room tab
 * keeps a copy per breakout room tab and answers through event.source. A
 * download in the main room tab uses these copies; a download in a breakout
 * room tab asks the main room tab for its data and copies first.
 *
 * Only already redacted entries cross tabs, only in memory, and only
 * between these two windows of the same origin.
 */
export class RoomLink {
  readonly instanceId = randomId();

  private identity: RoomIdentity | undefined;

  // Breakout room tab: how far the main room tab has been brought up to date.
  private sentLogs = 0;

  private sentStats = 0;

  private sentRevision = -1;

  private lastSentAt = 0;

  private flushTimer: ReturnType<typeof setInterval> | undefined;

  private pending = new Map<string, (content: ArchiveContent | undefined) => void>();

  // Main room tab: copies of the breakout room tabs, by instance id.
  private rooms = new Map<string, LinkedRoom>();

  // Breakout room tabs whose copy was dropped for MAX_LINKED_ROOMS: their
  // messages are ignored, or they would come back and push out another room.
  private droppedIds = new Set<string>();

  private snapshotRequested = new Set<string>();

  constructor(private source: CapturedData, private transport?: LinkTransport) {
    transport?.listen((data, reply) => this.receive(data, reply));
  }

  setIdentity(identity: RoomIdentity): void {
    const previous = this.identity;
    this.identity = identity;
    // A changed role or name goes to the main room tab with a new snapshot.
    const unchanged = previous
      && previous.meetingId === identity.meetingId
      && previous.userId === identity.userId
      && previous.breakout?.parentMeetingId === identity.breakout?.parentMeetingId
      && previous.breakout?.parentUserId === identity.breakout?.parentUserId
      && META_FIELDS.every((key) => previous.meta[key] === identity.meta[key]);
    if (unchanged || !this.parentKey()) return;

    this.sendSnapshot();
    if (this.flushTimer === undefined) {
      this.flushTimer = setInterval(() => this.flush(), LINK_FLUSH_INTERVAL_MS);
    }
  }

  /** This tab's own data as an archive room. */
  snapshot(meta: SessionMeta = this.identity?.meta ?? {}): RoomSnapshot {
    const { source } = this;
    const breakout = this.identity?.breakout;
    return {
      instanceId: this.instanceId,
      meta,
      breakout: breakout
        ? { sequence: breakout.sequence, parentMeetingId: breakout.parentMeetingId }
        : undefined,
      startedAt: source.startedAt,
      updatedAt: nowIso(),
      logs: source.logs.toArray(),
      droppedLogs: source.logs.droppedCount,
      events: source.events.toArray(),
      stats: source.stats.samples.toArray(),
      droppedStats: source.stats.samples.droppedCount,
      sessionEnd: source.detector.sessionEnd,
    };
  }

  /**
   * Everything a download from this tab contains. In a breakout room tab this
   * waits up to LINK_COLLECT_TIMEOUT_MS for the main room tab.
   */
  async gather(meta: SessionMeta): Promise<ArchiveContent> {
    const own = this.snapshot(meta);
    const alone: ArchiveContent = {
      root: own,
      breakouts: [],
      droppedBreakouts: 0,
      mainRoomMissing: false,
      exportedFrom: this.instanceId,
      unidentified: !this.identity,
    };
    const identity = this.identity;
    if (!identity) return alone;
    if (!identity.breakout) return this.ownArchive(own);

    const parent = this.parentKey();
    const content = parent ? await this.collect(parent) : undefined;
    if (!content) return { ...alone, mainRoomMissing: true };
    // This tab's own data is fresher than the main room tab's copy.
    const others = content.breakouts.filter((room) => room.instanceId !== this.instanceId);
    return { ...content, breakouts: [...others, own].sort(byStart), exportedFrom: this.instanceId };
  }

  /** Breakout room tab: send what is new since the last batch. */
  flush(): void {
    const parent = this.parentKey();
    if (!parent) return;
    const { logs, detector, stats } = this.source;
    // A cleared buffer (sampling switched off) cannot be expressed as an
    // append - start over with a snapshot.
    if (logs.pushedCount < this.sentLogs || stats.samples.pushedCount < this.sentStats) {
      this.sendSnapshot();
      return;
    }
    const freshLogs = logs.since(this.sentLogs);
    const freshStats = stats.samples.since(this.sentStats);
    const eventsChanged = detector.revision !== this.sentRevision;
    // An empty append now and then lets a reloaded main room tab notice this
    // tab and ask for a snapshot.
    const keepAlive = Date.now() - this.lastSentAt >= LINK_KEEPALIVE_MS;
    if (freshLogs.length === 0 && freshStats.length === 0 && !eventsChanged && !keepAlive) return;

    this.sentLogs = logs.pushedCount;
    this.sentStats = stats.samples.pushedCount;
    this.sentRevision = detector.revision;
    this.post({
      kind: 'append',
      parent,
      instanceId: this.instanceId,
      update: {
        updatedAt: nowIso(),
        logs: freshLogs,
        droppedLogs: logs.droppedCount,
        logLimit: logs.limit,
        stats: freshStats,
        droppedStats: stats.samples.droppedCount,
        events: eventsChanged ? this.source.events.toArray() : undefined,
        sessionEnd: detector.sessionEnd,
      },
    });
  }

  /** Breakout room tab: the page goes away (closed by BBB or the user). */
  pageHidden(): void {
    const parent = this.parentKey();
    if (!parent) return;
    this.flush();
    this.post({ kind: 'bye', parent, instanceId: this.instanceId, at: nowIso() });
  }

  private parentKey(): RoomKey | undefined {
    const breakout = this.identity?.breakout;
    return breakout?.parentMeetingId && breakout.parentUserId
      ? { meetingId: breakout.parentMeetingId, userId: breakout.parentUserId }
      : undefined;
  }

  private ownKey(): RoomKey | undefined {
    const identity = this.identity;
    return identity && !identity.breakout
      ? { meetingId: identity.meetingId, userId: identity.userId }
      : undefined;
  }

  private sendSnapshot(): void {
    const parent = this.parentKey();
    if (!parent) return;
    const { logs, detector, stats } = this.source;
    this.sentLogs = logs.pushedCount;
    this.sentStats = stats.samples.pushedCount;
    this.sentRevision = detector.revision;
    this.post({
      kind: 'snapshot', parent, room: this.snapshot(), logLimit: logs.limit,
    });
  }

  private collect(parent: RoomKey): Promise<ArchiveContent | undefined> {
    if (!this.transport?.canPost()) return Promise.resolve(undefined);
    const requestId = randomId();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve(undefined);
      }, LINK_COLLECT_TIMEOUT_MS);
      this.pending.set(requestId, (content) => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve(content);
      });
      this.post({ kind: 'collect', parent, requestId });
    });
  }

  private ownArchive(own: RoomSnapshot = this.snapshot()): ArchiveContent {
    return {
      root: own,
      breakouts: Array.from(this.rooms.values()).map((room) => room.toSnapshot()).sort(byStart),
      droppedBreakouts: this.droppedIds.size,
      mainRoomMissing: false,
      exportedFrom: own.instanceId,
    };
  }

  private post(msg: LinkMessage): void {
    try {
      this.transport?.post({ tag: LINK_MESSAGE_TAG, v: LINK_PROTOCOL_VERSION, msg });
      this.lastSentAt = Date.now();
    } catch (e) {
      // Linking is an extra - never let it break the capture.
    }
  }

  private receive(data: unknown, reply: (envelope: Envelope) => void): void {
    if (!isEnvelope(data)) return;
    try {
      this.handle(data.msg, (msg) => reply({ tag: LINK_MESSAGE_TAG, v: LINK_PROTOCOL_VERSION, msg }));
    } catch (e) {
      // A malformed message must not break the capture.
    }
  }

  private handle(msg: LinkMessage, reply: Reply): void {
    if (msg.kind === 'collected') {
      const resolve = this.pending.get(msg.requestId);
      if (resolve) resolve(validContent(msg.content));
      return;
    }

    // A breakout room tab only takes requests for a snapshot.
    if (this.parentKey()) {
      if (msg.kind === 'hello') this.sendSnapshot();
      return;
    }

    // A main room tab takes messages from its own breakout room tabs only.
    const own = this.ownKey();
    if (!own || msg.kind === 'hello' || !sameKey(msg.parent, own)) return;
    if (msg.kind === 'collect') {
      reply({ kind: 'collected', requestId: msg.requestId, content: this.ownArchive() });
      return;
    }

    const instanceId = msg.kind === 'snapshot' ? msg.room?.instanceId : msg.instanceId;
    if (!isString(instanceId) || this.droppedIds.has(instanceId)) return;
    const room = this.rooms.get(instanceId);

    if (msg.kind === 'snapshot') {
      const snapshot = validRoom(msg.room);
      if (snapshot) this.storeRoom(snapshot, isCount(msg.logLimit) ? msg.logLimit : this.source.logs.limit);
    } else if (!room) {
      // Missed the snapshot (this tab was reloaded): ask for it once.
      if (msg.kind === 'append' && !this.snapshotRequested.has(instanceId)) {
        this.snapshotRequested.add(instanceId);
        reply({ kind: 'hello' });
      }
    } else if (msg.kind === 'append') {
      const update = validUpdate(msg.update);
      if (update) room.apply(update);
    } else if (msg.kind === 'bye' && !room.closedAt) {
      room.close(isString(msg.at) ? msg.at : nowIso());
      this.source.detector.record('context', false, `Breakout room ${room.sequence ?? '?'}: tab closed`);
    }
  }

  private storeRoom(snapshot: RoomSnapshot, logLimit: number): void {
    const known = this.rooms.has(snapshot.instanceId);
    this.rooms.set(snapshot.instanceId, new LinkedRoom(snapshot, logLimit));
    this.snapshotRequested.delete(snapshot.instanceId);
    if (known) return;

    this.source.detector.record(
      'context',
      false,
      `Breakout room ${snapshot.breakout?.sequence ?? '?'} joined in another tab: its logs are collected here`,
    );
    if (this.rooms.size <= MAX_LINKED_ROOMS) return;
    // Drop the closed room, else the open one, that was updated longest ago.
    const rooms = Array.from(this.rooms.values())
      .sort((a, b) => (a.updatedAt < b.updatedAt ? -1 : Number(a.updatedAt > b.updatedAt)));
    const victim = rooms.find((room) => room.closedAt) ?? rooms[0];
    this.rooms.delete(victim.instanceId);
    this.droppedIds.add(victim.instanceId);
    this.source.detector.record(
      'context',
      false,
      `Breakout room ${victim.sequence ?? '?'}: no longer collected here (at most ${MAX_LINKED_ROOMS} rooms are kept)`,
    );
  }
}

/**
 * The browser transport: window.opener - the main room tab that opened this
 * breakout room tab - and event.source for the answers. Only an opener that
 * runs this plugin counts: a main room tab that went on to the logout page
 * is cross-origin (reading the property throws) or a page without the
 * plugin, and gets nothing. The target origin is a second guard.
 */
export function createBrowserTransport(): LinkTransport | undefined {
  if (typeof window === 'undefined') return undefined;
  const { origin } = window.location;
  const opener = (): Window | undefined => {
    try {
      const target = window.opener as Window | null;
      return target && target !== window && !target.closed && target.__BBB_LOG_COLLECTION_CORE__
        ? target
        : undefined;
    } catch (e) {
      return undefined;
    }
  };

  return {
    canPost: () => !!opener(),
    post(envelope: Envelope): void {
      opener()?.postMessage(envelope, origin);
    },
    listen(handler): void {
      window.addEventListener('message', (event: MessageEvent) => {
        if (event.origin !== origin) return;
        const source = event.source as Window | null;
        handler(event.data, (envelope) => {
          try {
            source?.postMessage(envelope, origin);
          } catch (e) {
            // ignore
          }
        });
      });
    },
  };
}
