# Guess the Word — Free4Talk External App

A spoken-clue guessing game for a Free4Talk room. Players take turns picking
a secret word, describing it out loud without saying it, and everyone else
shouts out guesses. Once someone gets it, the room rates how well the
word-owner described it (1–10), and the average becomes that round's score.

## How it works

- The room **host** (the participant with the `OWNER` role) runs the game
  logic and relays state to everyone else — the same host-authoritative
  pattern Free4Talk's own External App protocol is built around. The host
  must keep this app open for the game to keep running.
- **Turn order** can be "order joined" or "random" (host setting). Random
  order uses a proper, unbiased Fisher–Yates shuffle.
- **Word-owner's turn**: they privately type a secret word. Only they ever
  see it — it's relayed to them directly and never broadcast to the room.
- **Clue phase**: the word-owner describes the word out loud. When the room
  guesses it, the word-owner taps "Someone guessed it!" to move on.
- **Rating phase**: everyone except the word-owner (by default) rates the
  round 1–10. Once every current participant has rated, the round closes
  automatically and the average is added to the word-owner's score.
- **If the current word-owner leaves the room** mid-round, the game
  auto-skips them a few seconds later instead of stalling — no need for the
  host to notice and click Skip manually (though a manual Skip button is
  still there for the host).
- The **scoreboard** is sorted by average score and survives a host page
  refresh — it's only cleared through an explicit two-click "Reset
  scoreboard" control in Settings, never silently.
- The app responds to Free4Talk's `DISPLAY_MODE` message and switches to a
  compact layout automatically when minimized.

## Controls

- **Host only**: Settings (turn order, self-rating toggle, reset
  scoreboard), Start/Play again, Next player, Skip player.
- **Everyone**: Scoreboard toggle, light/dark theme toggle (floating button,
  top right — remembered per browser).

## Integration notes (Free4Talk protocol)

- Identity is resolved entirely through Free4Talk's own profile iframes
  (`external-app-client.html?type=avatar|name&id=...`), so this app never
  needs or stores a participant's real name — only their opaque room id.
- Uses the standard `READY` → `ME` → `PARTICIPANT_LIST` boot sequence, and
  `MESSAGE`/`TCP` for all peer traffic. Outgoing messages are batched into a
  single pipe-joined multicast per broadcast rather than one call per
  recipient.
- The host validates that any inbound game message actually comes from a
  participant currently in the room before acting on it; guests validate
  that state updates come from the current `OWNER`.
- Visual theme (light/dark, blue accent) is shared with Byte Drifter's other
  Free4Talk apps for a consistent look across the room; Free4Talk's own
  official brand palette isn't publicly documented, so this is a
  best-effort match rather than a confirmed one.
- Does not record or transmit audio — clues and guesses happen over the
  room's own voice chat.

## Publishing

1. Push `index.html`, `style.css`, `app.js`, and `icon.png` (48×48) to the
   root of a public GitHub repo and enable GitHub Pages.
2. Test first with Developer Mode: open a room with
   `?app-store-dev=true` appended to the URL, then add the app from App
   Store → Add New App using your Pages URL.
3. Once it works for you, email **free4talk.help@gmail.com** with subject
   "Request to Publish an External App on Free4Talk" and include: App Name
   (≤20 chars), App Description (≤150 chars), GitHub Username, GitHub
   Repository, App Path (`/` if the files sit at the repo root), and a
   contact email.
4. Test with a few real Free4Talk accounts in a live room before telling
   people it's public — multi-client timing (who guessed first, late
   joiners) is the part that's hardest to fully verify solo.
