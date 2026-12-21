# Guess the Word — Free4Talk External App

A shared room guessing game for Free4Talk.

## Game flow
1. The host starts the game and the app builds a turn sequence from people who opened the External App.
2. The current word-owner privately submits a word.
3. The word-owner sees the secret word and describes it aloud without saying or spelling it.
4. When someone guesses correctly, the word-owner presses **Someone guessed it!**
5. Everyone except the word-owner rates the clue-giving performance from 1–10.
6. The host advances to the next player after all eligible ratings are submitted.

## Scoring
- Each eligible player can submit one rating per turn.
- The word-owner cannot rate their own turn by default.
- Scores are the average rating for each player's word-owner turns.
- The scoreboard shows average score and vote count.
- Host must submit their own rating (unless they are the word-owner) before **Next player** becomes available.

## Controls
- Everyone: Scoreboard show/hide.
- Host only: Settings show/hide, start game, next player, skip player.
- Settings and scoreboard visibility are independent.
- Optional random turn order is available before starting.

## Install / publish
1. Upload `index.html`, `style.css`, and `app.js` to a GitHub repository.
2. Enable GitHub Pages for the repository.
3. Register the Pages URL as a Free4Talk External App using the platform's publishing instructions.
4. Open the app from the room's External Apps menu. Each participant must open the app to join the app session.

## Important integration notes
- This prototype uses Free4Talk's documented `READY`, `ME`, `PARTICIPANT_LIST`, and `MESSAGE` TCP messaging pattern.
- Only participants who have opened the External App are included in the player sequence.
- The host's app must remain open; the owner relays shared state.
- The host receives the secret word as part of relaying the session, but the word is not displayed in the host UI unless the host is the word-owner.
- This app does not record or process room audio. Guessing is done verbally.
- Test with two or more separate Free4Talk accounts before public release; message field names and permissions must be confirmed in the actual Free4Talk room.
