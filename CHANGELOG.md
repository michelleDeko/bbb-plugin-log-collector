# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.9] - 2026-12-15

### Added
- Breakout rooms: their logs now go into the same download as the main
  room. Each breakout room tab hands what it captures to the main room tab
  it was opened from, so nothing is lost when BigBlueButton closes the
  breakout room tab after the room ended. The archive has a folder per
  breakout room, and the summary lists the disconnects of all rooms. A
  download in a breakout room tab contains the main room as well. The data
  only moves between the two browser tabs on the user's device; nothing is
  sent to a server.

### Changed
- The privacy notice before the download mentions the breakout rooms; in a
  breakout room tab it says that the main room is included.
- The plugin is built against plugin SDK 1.0.0-beta.4, which BigBlueButton 4.0.8 ships. Servers
  with SDK 1.0.0-beta.3 (BigBlueButton 4.0.0 to 4.0.7) still load it.

### Fixed
- The plugin missed BigBlueButton's notice that the user left the meeting
  (meeting ended, removed by a moderator, moved to another breakout room,
  logged out): it waited for a "joined" notice that BigBlueButton sends
  before the plugin is loaded. Moving or removing a user could therefore
  open the disconnect panel.
- Phones: the privacy notice and the disconnect panel fit the screen. On
  narrow phones the text ran out of the panel, and in landscape the download
  button was below the screen and could not be reached. The buttons are now
  large enough to tap and stay visible while the text scrolls.

## [0.1.8] - 2026-10-16

### Added
- Italian translation, contributed via GitHub.
- Connection quality timeline: every 5 seconds the plugin records round-trip
  time, packet loss, jitter, bitrate and the network path (direct, or relayed
  through a TURN server) of each media connection. The archive contains it as
  `webrtc-stats.ndjson`, and the summary lists the worst values per
  connection, so support can see whether the network degraded before a
  disconnect. It causes no extra network traffic and contacts no other
  server; the new `collectWebRtcStats` setting switches it off.

### Changed
- IP addresses in the captured logs are replaced with stable aliases
  (`[ip-1]`, ...) before they are stored. The privacy notice before the
  download now mentions IP addresses and the connection quality values.

## [0.1.7] - 2026-10-16

### Fixed
- Ending a meeting opened the disconnect panel and listed a disconnect in the
  log summary on BigBlueButton 4.0, both for the moderator who ended it and
  for all participants. The same happened when a moderator removed a user or
  when a user joined again in another tab or on another device. Such
  deliberate session ends no longer count as disconnects; the summary names
  the session end and lists the connections it closed as expected. The panel
  now opens 5 seconds after a detected disconnect so the two can be told
  apart.

## [0.1.6] - 2026-10-08

### Changed
- Texts in the privacy dialog and the download summary use plain hyphens
  instead of em-dashes.

## [0.1.5] - 2026-10-08

### Changed
- Version numbers follow the BigBlueButton line: 0.1.x for BigBlueButton 4.0
  (this version), 0.0.x for BigBlueButton 3.x.
- Requires BigBlueButton 4.0.0-rc.5 or newer (plugin SDK 1.0.0-beta.3);
  earlier 4.0 pre-releases no longer load the plugin.

### Fixed
- BigBlueButton 4.0.0-rc.5 refused to load the plugin because the plugin
  required plugin SDK 0.1.x.
- LiveKit media disconnects were not detected on BigBlueButton 4.0.0-rc.1 and
  newer, whose client logs them with new texts; dropped connections, room
  errors, stalled or exhausted reconnects and fatal media errors open the
  disconnect panel again. Leaving the meeting still does not.
- The plugin SDK requested `locales/index.json` to discover available
  translations, which did not exist and caused an HTTP 404 in the browser
  console; the locale index listing the bundled translations (English,
  German) is now shipped with the build.
- Disconnect detection did not trigger on production servers: BBB's console
  stream renders log messages as text but does not expose the `logCode`
  object, so detection now additionally matches the known log message texts
  (log codes still match in development mode).
- A manual log download (or cancelling its privacy dialog) wrongly
  suppressed the automatic disconnect panel for 5 minutes; suppression now
  only applies when the panel itself was dismissed.
- New plugin builds were not picked up by browsers because the manifest
  version (BBB's cache buster) stayed unchanged - the version is now bumped
  with every deployable change, and the plugin logs its version on startup
  so the active build is verifiable in the console.

### Added
- Detection of LiveKit room disconnects (the media transport in BBB 4.0),
  including reconnect attempts and fatal reconnects - matched both by log
  code (development) and by log message text (production).
- Automatic client-side capture of browser console logs (including all
  BigBlueButton client logs) into a bounded in-memory buffer.
- Disconnect detection based on the BBB client's own log codes (audio bridges,
  GraphQL connection), the client's "critical" connection-quality rating
  (the "loss in your connection" alert), WebRTC/ICE state changes, WebSocket
  close codes and browser online/offline events.
- "Download diagnostic logs (ZIP)" entry in the options dropdown (top right),
  available at any time.
- Automatic panel below the toast area offering the log download when a
  disconnect is detected, with a "Don't show again" option for the rest of
  the meeting.
- GDPR consent dialog shown before every download, explaining what the
  archive contains; the ZIP is created locally and never transmitted.
- Data minimization: session tokens, JWTs and URL query strings are redacted;
  names and IDs of other participants are pseudonymized on a best-effort
  basis before entries are stored.
- German and English localization.

### Security
- Updated development tooling (webpack-dev-server 6, copy-webpack-plugin 14)
  to resolve all `npm audit` findings and deprecated transitive packages
  (build output is unaffected).
