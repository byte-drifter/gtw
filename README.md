# QuietBoard — Free4Talk External App

A mobile-friendly anonymous thought wall and live poll prototype.

## Project structure
- `index.html` — page structure
- `style.css` — styling
- `app.js` — Free4Talk messaging integration and app behavior
- `icon.png` — app icon (48 × 48 PNG)

Keep all files in the same directory when hosting with GitHub Pages.

## How room members join
1. The host opens QuietBoard from Free4Talk External Apps.
2. Other members should open QuietBoard from the room's External Apps / Apps menu, if it is available to them.
3. After the app opens, members join the existing app session and can post directly on the board. They do not need to keep opening the host's profile to post.

**Platform limitation:** The documented External App protocol only exposes participants who have opened/joined the app session. It does not provide a documented API for an app to force-open itself for every voice-room member. If Free4Talk's room UI does not offer QuietBoard in a room-level Apps menu, the app itself cannot add that launch button or silently enroll everyone. See the [Integration Protocol](https://github.com/daoquangphuong/app-store/blob/main/Integration-Protocol.md).

## Important implementation notes
- The host must keep the app open to manage the shared state; automatic owner transfer is not documented.
- Posts hide names and avatars, but this is anonymous display, not a promise of untraceable network traffic. Free4Talk's message protocol includes sender IDs.
- Poll totals are broadcast as aggregates. Individual voter IDs/choices are kept in the host app's local state and are not included in the shared board snapshot.
- Test in a real Free4Talk room with separate host and guest accounts before public release.
