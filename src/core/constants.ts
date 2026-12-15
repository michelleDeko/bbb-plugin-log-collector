export const PLUGIN_NAME = 'BbbPluginLogCollection';
export const PLUGIN_VERSION = '0.1.9';

export const DEFAULT_MAX_LOG_ENTRIES = 10000;
export const MAX_EVENT_ENTRIES = 1000;

// WebRTC quality sampling (webrtcStats.ts): one getStats() round over all
// open peer connections every 5 s. One row per connection and round, so the
// buffer holds about 7 hours of a single connection, proportionally less
// with more connections open at the same time.
export const STATS_SAMPLE_INTERVAL_MS = 5_000;
export const MAX_STATS_SAMPLES = 5000;

// Breakout rooms open in a tab of their own, which BBB closes 20 s after the
// room ended. Each breakout room tab therefore hands what it captured to the
// main room tab it was opened from (roomLink.ts) - in memory, through
// window.opener, never through a server.
export const LINK_MESSAGE_TAG = 'bbb-plugin-log-collection';
export const LINK_PROTOCOL_VERSION = 1;
// How often a breakout room tab sends its new entries to the main room tab.
export const LINK_FLUSH_INTERVAL_MS = 2_000;
// A breakout room tab with nothing new still reports this often, so a main
// room tab that was reloaded notices it and asks for its data.
export const LINK_KEEPALIVE_MS = 10_000;
// How long a download in a breakout room tab waits for the main room tab's
// data before it falls back to the breakout room alone. The main room tab
// normally answers within milliseconds.
export const LINK_COLLECT_TIMEOUT_MS = 3_000;
// Breakout room copies kept in the main room tab; a moderator visiting many
// rooms would otherwise grow the memory without bound (BBB allows up to 16
// rooms, a room joined twice counts twice). Closed rooms go first.
export const MAX_LINKED_ROOMS = 20;

// Minimum time between two disconnect panels, so a flapping connection
// does not re-open the panel on every retry.
export const ALERT_DEBOUNCE_MS = 30_000;

// After the user dismissed the panel (or downloaded the logs), a connection
// that stays bad keeps producing alerts - stay quiet for this long.
export const ALERT_SUPPRESS_AFTER_DISMISS_MS = 5 * 60_000;

// An alert is only raised if the session is still running this long after
// the signal. When a meeting ends or a moderator removes the user, the media
// and meeting connections are torn down slightly before (or after) the
// client learns why - an alert inside this window is dropped once the
// session turns out to have ended deliberately.
export const ALERT_CONFIRM_DELAY_MS = 5_000;

// The bigbluebutton-html5 client logs through browser-bunyan onto the console,
// each record carrying a `logCode`. The codes below are taken from the BBB
// source (connection-manager, audio-manager, SIP.js/SFU/LiveKit bridges) and
// mark situations where BBB itself noticed a connection problem.

// The whole meeting connection (GraphQL websocket) dropped or errored.
// (graphql_server_closed_connection is a deliberate session end, see
// SESSION_END_RULES.)
export const MEETING_DISCONNECT_CODES: string[] = [
  'connection_terminated',
  'connection_error',
  'graphql_websocket_closed',
  'graphql_network_error',
];

// The audio/media connection dropped, failed or is reconnecting.
// BBB 4.0 removed the SIP.js audio bridge (LiveKit is the default transport);
// the sip_js/sipjs codes are kept so this list also matches on 3.x servers.
export const AUDIO_DISCONNECT_CODES: string[] = [
  'audio_failure',
  'audio_join_failure',
  'audio_reconnecting',
  'sfuaudio_error',
  'sfuaudio_error_try_to_reconnect',
  'sfuaudio_reconnect_failed',
  'sip_js_session_ua_disconnected',
  'sip_js_session_ua_reconnecting',
  'sip_js_session_ua_reconnection_attempt',
  'sipjs_ice_failed_before',
  'sipjs_ice_failed_after',
  'sipjs_ice_closed',
  'livekit_audio_fatal_publish_error_reconnect',
  'livekit_audio_subscription_failed',
  // LiveKit primary room = the media transport in BBB 4.0 (audio, webcams,
  // screen). BBB 4.0.0-rc.1 and later log it with the "livekit_primary"
  // prefix (base-room component). Secondary rooms (breakout listening) log
  // as livekit_secondary_<room> and are only kept as context.
  'livekit_primary_disconnected',
  'livekit_primary_error',
  'livekit_primary_reconnect_stalled',
  'livekit_primary_reconnect_exhausted',
  'livekit_primary_fatal_error_reconnect',
  'livekit_primary_fatal_error_disconnect_failed',
];

// BBB logs LiveKit's DisconnectReason as a number ("livekit_primary: room
// disconnected, reason=N", values from livekit_models.proto). 1 =
// CLIENT_INITIATED: the client closed the room itself, when leaving or in
// BBB's own reconnect cycle - not an incident, but not a session end either.
// 2 and 5 end the session (SESSION_END_RULES); 4 = PARTICIPANT_REMOVED stays
// alerting, because the server also sends it when it cleans up after a real
// connection loss - a moderator removing the user is recognized by the
// meeting status instead (see ALERT_CONFIRM_DELAY_MS).
export const NORMAL_LEAVE_PATTERN = /reason=(1|CLIENT_INITIATED)\b/i;

// Log lines that show the session ended on purpose: everything that
// disconnects afterwards is expected and must not alert. The meeting status
// event of the BBB core (meetingStatusMonitor.ts) covers the remaining cases
// (meeting ended, user removed, logged out). Matched on every level.
export interface SessionEndRule {
  pattern: RegExp;
  category: 'audio' | 'meeting';
  reason: string;
}

export const SESSION_END_RULES: SessionEndRule[] = [
  // end-meeting-confirmation: this user ended the meeting for everybody.
  { pattern: /clicked on EndMeeting and confirmed/i, category: 'meeting', reason: 'this user ended the meeting' },
  // 5 = ROOM_DELETED: bbb-webrtc-sfu deletes the LiveKit room only when the
  // meeting ends.
  { pattern: /livekit_primary: room disconnected, reason=(5|ROOM_DELETED)\b/i, category: 'audio', reason: 'the meeting ended (LiveKit room deleted)' }, // livekit_primary_disconnected
  // 2 = DUPLICATE_IDENTITY: the same user joined again (another tab or
  // device), which takes the media session over.
  { pattern: /livekit_primary: room disconnected, reason=(2|DUPLICATE_IDENTITY)\b/i, category: 'audio', reason: 'the user joined again elsewhere' }, // livekit_primary_disconnected
  // bbb-graphql-middleware sends this over a working connection when it
  // refuses or replaces the session (e.g. the user joined again).
  { pattern: /Graphql Server closed the connection/i, category: 'meeting', reason: 'the server ended this session' }, // graphql_server_closed_connection
];

// Useful timeline context, but not an incident by itself
// (normal joins/leaves, recoveries, connection-quality ratings).
export const CONTEXT_CODES: string[] = [
  'audio_joining',
  'audio_joined',
  'audio_ended',
  'sip_js_call_terminated',
  'sip_js_session_terminated',
  'sip_js_session_ua_connected',
  'sip_js_session_ua_reconnected',
  'sip_js_ice_connection_success',
  'sip_js_ice_connection_success_after_success',
  'audiocontrols_leave_audio',
  'livekit_audio_published',
  'livekit_audio_exit',
  'livekit_primary_connected',
  'livekit_primary_signal_connected',
  'livekit_primary_conn_state',
  'livekit_primary_prepare_error',
];

export const QUALITY_CODES: string[] = [
  'stats_connection_state',
  'stats_livekit_conn_state',
  'stats_packet_loss_state',
  'stats_rtt_state',
  'stats_ping_state',
];

// IMPORTANT: in production the BBB client logs through browser-bunyan's
// ConsoleFormattedStream, which renders the message text but does NOT pass
// the logCode object to the console (verified empirically against
// browser-bunyan 1.8.0; the logCode-carrying local ConsoleStream is only
// active with DETAILED_LOGS in development). The logCode lists above
// therefore only match in dev - production detection relies on these
// message-text patterns, taken verbatim from the BBB client sources.
// Matched against warn/error lines only.
export interface AlertingMessageRule {
  pattern: RegExp;
  category: 'audio' | 'meeting' | 'quality';
}

export const ALERTING_MESSAGE_PATTERNS: AlertingMessageRule[] = [
  // connection-status: triggers BBB's own "A loss in your connection has
  // been detected" notification (stats_rtt_state and friends).
  { pattern: /Connection status changed to critical/i, category: 'quality' },
  // audio-manager / bridges
  { pattern: /Attempting to reconnect audio/i, category: 'audio' }, // audio_reconnecting
  { pattern: /Audio error|Error enabling audio/i, category: 'audio' }, // audio_failure / audio_join_failure
  { pattern: /SFU audio (failed|reconnect failed)/i, category: 'audio' }, // sfuaudio_*
  { pattern: /ICE (connection|negotiation) failed/i, category: 'audio' }, // sipjs_ice_failed_*
  { pattern: /User agent (disconnected|failed to (re)?connect)/i, category: 'audio' }, // sip_js_session_ua_*
  { pattern: /LiveKit: fatal audio publish error/i, category: 'audio' }, // livekit_audio_fatal_publish_error_reconnect
  { pattern: /LiveKit: failed to subscribe to microphone/i, category: 'audio' }, // livekit_audio_subscription_failed
  // LiveKit primary room = the media transport in BBB 4.0. A disconnect with
  // reason=1/CLIENT_INITIATED is the client's own doing, not an incident
  // (reasons 2 and 5 are caught earlier by SESSION_END_RULES).
  { pattern: /livekit_primary: room disconnected, reason=(?!(1|CLIENT_INITIATED)\b)/i, category: 'audio' }, // livekit_primary_disconnected
  { pattern: /livekit_primary: room error/i, category: 'audio' }, // livekit_primary_error
  { pattern: /livekit_primary: room stalled/i, category: 'audio' }, // livekit_primary_reconnect_stalled
  { pattern: /livekit_primary: reconnect attempts exhausted/i, category: 'audio' }, // livekit_primary_reconnect_exhausted
  { pattern: /livekit_primary: fatal error/i, category: 'audio' }, // livekit_primary_fatal_error_reconnect
  { pattern: /livekit_primary: failed to disconnect during fatal error recovery/i, category: 'audio' }, // livekit_primary_fatal_error_disconnect_failed
  // connection-manager (GraphQL websocket)
  { pattern: /Connection terminated|Connection error \(/i, category: 'meeting' }, // connection_terminated / connection_error
  { pattern: /Graphql Server closed the connection/i, category: 'meeting' }, // graphql_server_closed_connection
  { pattern: /WebSocket closed with code 1006/i, category: 'meeting' }, // graphql_websocket_closed, abnormal
];

// Fallback for BBB versions with changed/unknown logCodes: warn/error console
// lines matching this are still recorded as (non-alerting) events.
export const FALLBACK_DISCONNECT_PATTERN = /\b(disconnect(ed|ing)?|connection (lost|closed|terminated|failed)|ice (connection )?(failed|closed)|reconnect(ing|ion)?)\b/i;
