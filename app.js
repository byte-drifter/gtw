(() => {
  "use strict";

  // FIX #71/#72: accept known Free4Talk origins and learn the real one dynamically.
  const KNOWN_ORIGINS = new Set([
    "https://www.free4talk.com",
    "https://free4talk.com",
    "https://app.free4talk.com"
  ]);
  const DEFAULT_ORIGIN = "https://www.free4talk.com";
  const $ = id => document.getElementById(id);

  const state = {
    me: null,
    role: null,
    origin: DEFAULT_ORIGIN,      // learned from first message
    participants: [],
    profiles: {},               // id -> { name, avatar }
    ready: false,
    players: [],
    turn: 0,
    phase: "lobby",             // lobby | word | clue | rate | finished
    secretWord: null,
    secretWordTurn: -1,         // FIX #50/#52: tag the turn the word belongs to
    lastReveal: null,
    ratings: {},
    myRating: null,
    scores: {},
    settings: { allowSelfRate: false },
    showScore: false,
    showSettings: false,
    hostId: null                // FIX #19: remember authoritative host id
  };

  const isHost = () => state.role === "OWNER";
  // FIX #73: don't treat numeric 0 as empty
  const myId = () => String(state.me ?? "");
  const ownerId = () => state.hostId || String(state.participants.find(p => p.role === "OWNER")?.id ?? "");
  const ids = () => state.participants.map(p => String(p.id)).filter(Boolean);
  const findParticipant = id => state.participants.find(x => String(x.id) === String(id));
  const currentId = () => state.players[state.turn] != null ? String(state.players[state.turn]) : null;
  const isMyTurn = () => currentId() !== null && currentId() === myId();

  function pickField(obj, keys) {
    if (!obj || typeof obj !== "object") return "";
    for (const k of keys) {
      const v = obj[k];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
    for (const nested of ["user", "profile", "member", "participant", "data"]) {
      if (obj[nested] && typeof obj[nested] === "object") {
        const v = pickField(obj[nested], keys);
        if (v) return v;
      }
    }
    return "";
  }

  function ingestProfile(raw) {
    if (!raw || typeof raw !== "object") return;
    const id = raw.id ?? raw.userId ?? raw.user_id ?? raw.uid ?? raw.user?.id;
    if (id === undefined || id === null) return;
    const key = String(id);
    const name = pickField(raw, ["name", "displayName", "display_name", "fullName", "full_name", "username", "userName", "nick", "nickname"]);
    const avatar = pickField(raw, ["avatar", "avatarUrl", "avatar_url", "photo", "photoUrl", "photo_url", "picture", "pictureUrl", "image", "imageUrl", "pic", "thumbnail"]);
    const prev = state.profiles[key] || {};
    state.profiles[key] = {
      name: name || prev.name || "",
      avatar: avatar || prev.avatar || ""
    };
  }

  function playerName(id) {
    const key = String(id ?? "");
    if (!key) return "Waiting…";
    const p = state.profiles[key];
    if (p?.name) return p.name;
    const raw = findParticipant(key);
    const found = pickField(raw, ["name", "displayName", "display_name", "fullName", "username", "nick"]);
    return found || `Player ${key.slice(-4)}`;
  }

  function playerAvatar(id) {
    const key = String(id ?? "");
    if (!key) return "";
    return state.profiles[key]?.avatar ||
      pickField(findParticipant(key), ["avatar", "avatarUrl", "avatar_url", "photo", "photoUrl", "picture", "image"]);
  }

  // FIX #74/#75: don't treat falsy ids (0) as "no recipient"
  const send = (to, data) => {
    const target = to === undefined || to === null || to === "" ? "" : String(to);
    if (!target) return;
    window.parent.postMessage(
      { cmd: "MESSAGE", protocol: "TCP", to: target, data },
      state.origin === "*" ? "*" : state.origin
    );
  };
  const sendHost = data => { if (!isHost()) send(ownerId(), data); };
  const show = (id, on) => $(id).classList.toggle("hidden", !on);
  const setStatus = (text, ok = true) => {
    $("connection").textContent = text;
    $("connection").style.color = ok ? "var(--green)" : "var(--red)";
  };

  function makeAvatar(id, size = "") {
    const url = playerAvatar(id);
    const name = playerName(id);
    if (url) {
      const img = document.createElement("img");
      img.className = `avatar ${size}`.trim();
      img.src = url;
      img.alt = name;
      img.referrerPolicy = "no-referrer";
      img.onerror = () => {
        const fb = document.createElement("div");
        fb.className = `avatar ${size}`.trim();
        fb.textContent = (name[0] || "?").toUpperCase();
        img.replaceWith(fb);
      };
      return img;
    }
    const div = document.createElement("div");
    div.className = `avatar ${size}`.trim();
    div.textContent = (name[0] || "?").toUpperCase();
    return div;
  }

  function makePerson(id, subtitle = "", size = "") {
    const wrap = document.createElement("div");
    wrap.className = `person ${size === "lg" ? "person-lg" : ""}`.trim();
    wrap.append(makeAvatar(id, size));
    const info = document.createElement("div");
    info.style.minWidth = "0";
    const nm = document.createElement("div");
    nm.className = "person-name";
    nm.textContent = id ? playerName(id) : "Waiting…";
    info.append(nm);
    if (subtitle) {
      const sub = document.createElement("div");
      sub.className = "small muted";
      sub.textContent = subtitle;
      info.append(sub);
    }
    wrap.append(info);
    return wrap;
  }

  function publicState() {
    return {
      type: "GTW_STATE",
      players: state.players.map(String),
      turn: state.turn,
      phase: state.phase,
      lastReveal: state.lastReveal,
      ratings: state.ratings,
      scores: state.scores,
      settings: state.settings,
      profiles: state.profiles
    };
  }

  function broadcast() {
    if (!isHost()) return;
    for (const id of ids()) if (id !== myId()) send(id, publicState());
  }

  // FIX #50/#52: tag private word with the turn number so receivers can buffer it.
  function sendPrivateWord(to) {
    if (isHost() && to) {
      send(to, { type: "GTW_PRIVATE_WORD", word: state.secretWord || "", turn: state.turn });
    }
  }

  function sendHelloToHost() {
    if (isHost() || !state.me) return;
    const mine = state.profiles[myId()] || {};
    sendHost({ type: "GTW_HELLO", id: myId(), name: mine.name || "", avatar: mine.avatar || "" });
  }

  // FIX #6/#29: keep player list in sync with participants; mid-game removals handled.
  function refreshRoster() {
    if (!isHost()) return;
    const present = ids();
    const presentSet = new Set(present);
    if (state.phase === "lobby" || state.phase === "finished") {
      state.players = present;
      if (state.turn >= state.players.length) state.turn = 0;
      return;
    }
    // Mid-game: drop players who left.
    const before = state.players.map(String);
    const after = before.filter(id => presentSet.has(id));
    if (after.length === before.length) return; // no change
    const currentBefore = before[state.turn] ? String(before[state.turn]) : null;
    state.players = after;
    if (state.turn >= state.players.length) {
      state.phase = "finished";
      state.turn = Math.max(0, state.players.length - 1);
      state.secretWord = null;
      return;
    }
    // If the removed player was the current word-owner, move on.
    if (currentBefore && !after.includes(currentBefore)) {
      if (state.phase === "clue" && state.secretWord) {
        state.lastReveal = { ownerId: currentBefore, word: state.secretWord };
      }
      state.secretWord = null;
      state.ratings = {};
      state.myRating = null;
      // stay on the same index — it now points to the next player
      state.phase = "word";
    } else if (state.phase === "rate") {
      // If a rater left, ratings are still valid; allRatingsIn will now pass.
    }
  }

  // FIX #7: only count players who are actually present.
  function allRatingsIn() {
    if (!state.players.length) return false;
    const present = new Set(ids());
    const eligible = state.players
      .map(String)
      .filter(id => present.has(id))
      .filter(id => state.settings.allowSelfRate || id !== currentId());
    if (!eligible.length) return false;
    return eligible.every(id => state.ratings[id] !== undefined);
  }

  function renderRoomPlayers() {
    const root = $("roomPlayers");
    root.replaceChildren();
    const roomIds = Array.from(new Set([...state.players.map(String), ...ids()]));
    $("roomCount").textContent = String(roomIds.length);
    const activeId = String(currentId() ?? "");
    const inGame = state.phase === "word" || state.phase === "clue" || state.phase === "rate";

    roomIds.forEach(id => {
      const chip = document.createElement("div");
      const isOwnerNow = inGame && id === activeId;
      chip.className = `player-chip ${isOwnerNow ? "active" : ""}`.trim();
      chip.append(makeAvatar(id, "sm"));
      const nm = document.createElement("span");
      nm.className = "person-name";
      nm.textContent = playerName(id);
      chip.append(nm);
      if (isOwnerNow) {
        const b = document.createElement("span");
        b.className = "badge-owner";
        b.textContent = "Word owner";
        chip.append(b);
      }
      root.append(chip);
    });
  }

  function renderScores() {
    const root = $("scoreRows");
    root.replaceChildren();
    const roomIds = Array.from(new Set([...state.players.map(String), ...ids()]));
    const rows = roomIds.map(id => {
      const s = state.scores[id] || { total: 0, count: 0 };
      return { id, count: s.count, avg: s.count ? s.total / s.count : -1 };
    }).sort((a, b) => b.avg - a.avg || b.count - a.count || playerName(a.id).localeCompare(playerName(b.id)));

    rows.forEach((r, i) => {
      const row = document.createElement("div");
      row.className = "score-row";
      const rank = document.createElement("div");
      rank.className = "rank";
      rank.textContent = "#" + (i + 1);
      const val = document.createElement("div");
      val.className = "score-value";
      val.textContent = r.count ? `${r.avg.toFixed(1)}/10` : "—";
      row.append(rank, makePerson(r.id, `${r.count} vote${r.count === 1 ? "" : "s"}`, "sm"), val);
      root.append(row);
    });
  }

  function renderRoster() {
    const root = $("roster");
    root.replaceChildren();
    state.players.forEach((id, i) => {
      const row = document.createElement("div");
      row.className = "roster-item";
      const idx = document.createElement("div");
      idx.className = "rank";
      idx.textContent = i + 1;
      const tag = document.createElement("span");
      tag.className = "small muted";
      tag.textContent = String(id) === String(currentId()) ? "Current" : "";
      row.append(idx, makePerson(id, "", "sm"), tag);
      root.append(row);
    });
  }

  function syncSettingsUI() {
    // FIX #55/#56: keep settings UI in sync with state on host.
    if (!isHost()) return;
    const selfBox = $("allowSelfRate");
    if (selfBox && selfBox.checked !== !!state.settings.allowSelfRate) {
      selfBox.checked = !!state.settings.allowSelfRate;
    }
  }

  function render() {
    show("app", state.ready);
    show("setup", !state.ready);
    $("scoreToggle").textContent = state.showScore ? "Hide scoreboard" : "Scoreboard";
    $("settingsToggle").textContent = state.showSettings ? "Hide settings" : "Settings";
    show("settingsToggle", isHost());
    show("scorePanel", state.showScore);
    show("settingsPanel", isHost() && state.showSettings);
    syncSettingsUI();

    const total = state.players.length;
    $("roundLabel").textContent = state.phase === "lobby" ? "Lobby" : `Turn ${Math.min(state.turn + 1, total)}/${total}`;
    $("turnCounter").textContent = total ? `${Math.min(state.turn + 1, total)} of ${total}` : "—";

    const selfRateNote = state.settings.allowSelfRate ? "Everyone rates this turn (1–10)." : "Everyone except the word-owner rates this turn (1–10).";
    const phaseText = {
      lobby: ["GET READY", "Waiting for host", "Host starts when everyone is in."],
      word: ["SECRET WORD", "Choose your word", "Word-owner submits a secret word."],
      clue: ["GIVE CLUES", "Describe your word", "Give spoken clues. Everyone else guesses aloud."],
      rate: ["RATE ROUND", "Word revealed — rate the clues", selfRateNote],
      finished: ["DONE", "Game complete", "Host can start another game."]
    }[state.phase] || ["ROOM GAME", "Guess the word", ""];

    $("phaseEyebrow").textContent = phaseText[0];
    $("phaseTitle").textContent = phaseText[1];
    $("phaseHelp").textContent = phaseText[2];

    const sub = state.phase === "lobby" ? "Up next" : "Word-owner";
    $("currentPlayerCard").replaceChildren(makePerson(currentId(), sub, "lg"));

    const showReveal = (state.phase === "rate" || state.phase === "finished") && !!state.lastReveal?.word;
    show("revealBox", showReveal);
    if (showReveal) {
      $("revealedWord").textContent = state.lastReveal.word;
      $("revealedOwner").textContent = `Word by ${playerName(state.lastReveal.ownerId)}`;
    }

    show("wordSubmitArea", state.phase === "word" && isMyTurn());
    show("clueArea", state.phase === "clue");
    show("privateWordBox", state.phase === "clue" && isMyTurn() && !!state.secretWord);
    $("privateWord").textContent = state.secretWord || "";
    $("clueStatus").textContent = isMyTurn()
      ? "Give clues aloud. Don't say or spell the word."
      : `${playerName(currentId())} is giving clues. Guess aloud!`;
    show("markGuessed", state.phase === "clue" && isMyTurn());

    show("ratingArea", state.phase === "rate");

    const rate = $("ratingButtons");
    rate.replaceChildren();
    const canRate = state.phase === "rate" && (state.settings.allowSelfRate || !isMyTurn());
    for (let n = 1; n <= 10; n++) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = n;
      b.className = state.myRating === n ? "chosen" : "";
      b.disabled = !canRate || state.myRating !== null;
      b.onclick = () => submitRating(n);
      rate.append(b);
    }
    if (state.myRating !== null) {
      $("ratingStatus").textContent = `Your rating: ${state.myRating}/10`;
    } else if (!canRate) {
      $("ratingStatus").textContent = state.settings.allowSelfRate
        ? "Choose one rating."
        : "Word-owner cannot rate their own turn.";
    } else {
      $("ratingStatus").textContent = "Choose one rating.";
    }

    show("hostActions", isHost());
    show("startGame", isHost() && (state.phase === "lobby" || state.phase === "finished"));
    // FIX #25/#26: host can always advance in rate (force) and skip in word/clue/rate.
    show("nextTurn", isHost() && state.phase === "rate");
    show("skipTurn", isHost() && (state.phase === "word" || state.phase === "clue" || state.phase === "rate"));
    $("startGame").disabled = state.players.length < 2;

    // FIX #57: label reflects whether all ratings are in.
    if (isHost() && state.phase === "rate") {
      $("nextTurn").textContent = allRatingsIn() ? "Next player" : "Force next";
    } else {
      $("nextTurn").textContent = "Next player";
    }

    renderRoomPlayers();
    renderScores();
    if (isHost()) renderRoster();
  }

  function start() {
    if (!isHost() || state.players.length < 2) return;
    if ($("turnOrder").value === "random") state.players.sort(() => Math.random() - 0.5);
    state.settings.allowSelfRate = $("allowSelfRate").checked;
    state.turn = 0;
    state.phase = "word";
    state.secretWord = null;
    state.secretWordTurn = -1;
    state.lastReveal = null;
    state.ratings = {};
    state.myRating = null;
    // FIX #61: reset scores for a fresh game.
    state.scores = {};
    $("secretWord").value = "";
    broadcast();
    render();
  }

  function submitWord() {
    const word = $("secretWord").value.trim().replace(/\s+/g, " ").slice(0, 50);
    if (!word || !isMyTurn() || state.phase !== "word") return;
    if (isHost()) acceptWord(myId(), word);
    else sendHost({ type: "GTW_WORD", word });
    $("secretWord").value = "";
  }

  function acceptWord(from, word) {
    if (!isHost() || String(from) !== String(currentId()) || state.phase !== "word") return;
    const clean = String(word || "").trim().replace(/\s+/g, " ").slice(0, 50);
    if (!clean) return;
    state.secretWord = clean;
    state.secretWordTurn = state.turn;
    state.lastReveal = null;
    state.phase = "clue";
    // FIX #52: send state first, then private word — and include turn in both.
    broadcast();
    if (String(from) !== myId()) sendPrivateWord(from);
    render();
  }

  function markGuessed() {
    if (!isMyTurn() || state.phase !== "clue") return;
    if (isHost()) finishClue();
    else sendHost({ type: "GTW_GUESSED" });
  }

  function finishClue() {
    if (!isHost() || state.phase !== "clue") return;
    state.lastReveal = { ownerId: String(currentId()), word: state.secretWord || "" };
    state.secretWord = null;
    state.secretWordTurn = -1;
    state.phase = "rate";
    state.ratings = {};
    state.myRating = null;
    broadcast();
    render();
  }

  function submitRating(n) {
    if (state.phase !== "rate" || state.myRating !== null || (!state.settings.allowSelfRate && isMyTurn())) return;
    if (isHost()) acceptRating(myId(), n);
    else sendHost({ type: "GTW_RATE", rating: n });
  }

  function acceptRating(from, n) {
    if (!isHost() || state.phase !== "rate" || !Number.isInteger(n) || n < 1 || n > 10) return;
    // FIX #3: normalize the comparison.
    if (!state.players.map(String).includes(String(from))) return;
    if (!state.settings.allowSelfRate && String(from) === String(currentId())) return;
    if (state.ratings[String(from)] !== undefined) return;
    state.ratings[String(from)] = n;
    const id = String(currentId());
    const s = state.scores[id] || { total: 0, count: 0 };
    s.total += n;
    s.count++;
    state.scores[id] = s;
    if (String(from) === myId()) state.myRating = n;
    broadcast();
    render();
  }

  function advanceTurn(skip = false) {
    if (!isHost()) return;
    if (skip && state.phase === "clue" && state.secretWord) {
      state.lastReveal = { ownerId: String(currentId()), word: state.secretWord };
    }
    // FIX #6: if skipping a stuck rater in rate, just advance.
    state.turn++;
    state.secretWord = null;
    state.secretWordTurn = -1;
    state.ratings = {};
    state.myRating = null;
    $("secretWord").value = "";
    if (state.turn >= state.players.length) {
      state.phase = "finished";
      state.turn = Math.max(0, state.players.length - 1);
    } else {
      state.phase = "word";
    }
    broadcast();
    render();
  }

  // FIX #19/#20: host identity can come from ME/participants; learn it early.
  function noteHost(id) {
    if (!id) return;
    if (String(id) !== String(state.hostId || "")) state.hostId = String(id);
  }

  function handle(event) {
    if (event.source !== window.parent) return;
    // FIX #71: accept both known origins; learn the real one from the first valid message.
    const origin = event.origin;
    if (origin && !KNOWN_ORIGINS.has(origin)) return;
    const m = event.data;
    if (!m || typeof m !== "object") return;
    if (origin && state.origin !== origin) state.origin = origin;

    if (m.cmd === "ME") {
      state.me = m.data?.id ?? null;
      state.role = m.data?.role ?? null;
      if (state.role === "OWNER" && state.me !== null) noteHost(state.me);
      ingestProfile(m.data);
      setStatus(isHost() ? "Host" : "Joined");
      // FIX #9: try hello now, and again once participants arrive.
      sendHelloToHost();
      if (isHost()) { refreshRoster(); broadcast(); }
      render();
    } else if (m.cmd === "PARTICIPANT_LIST") {
      state.participants = Array.isArray(m.data) ? m.data : [];
      state.participants.forEach(ingestProfile);
      // FIX #19: learn host id from participant list too.
      const owner = state.participants.find(p => p.role === "OWNER");
      if (owner) noteHost(owner.id);
      if (isHost()) { refreshRoster(); broadcast(); render(); }
      else if (state.me) {
        sendHelloToHost();
        sendHost({ type: "GTW_REQUEST" });
        render();
      }
    } else if (m.cmd === "READY") {
      if (state.me === undefined || state.me === null) {
        $("fatal").textContent = "Free4Talk did not provide a participant ID. Reopen the app.";
        show("fatal", true);
        return;
      }
      state.ready = true;
      if (isHost()) refreshRoster();
      setStatus(isHost() ? "Host ready" : "Connected");
      sendHelloToHost();
      render();
    } else if (m.cmd === "MESSAGE") {
      const d = m.data || {};
      if (isHost()) {
        if (!state.participants.some(p => String(p.id) === String(m.from))) return;
        if (d.type === "GTW_HELLO") {
          state.profiles[String(m.from)] = {
            name: String(d.name || "").trim() || state.profiles[String(m.from)]?.name || "",
            avatar: String(d.avatar || "").trim() || state.profiles[String(m.from)]?.avatar || ""
          };
          broadcast();
          render();
        } else if (d.type === "GTW_WORD") acceptWord(m.from, d.word);
        else if (d.type === "GTW_GUESSED" && String(m.from) === String(currentId())) finishClue();
        else if (d.type === "GTW_RATE") acceptRating(String(m.from), Number(d.rating));
        else if (d.type === "GTW_REQUEST") {
          send(m.from, publicState());
          if (String(m.from) === String(currentId()) && state.secretWord) sendPrivateWord(m.from);
        }
      } else {
        // FIX #19: accept host messages even if we haven't learned hostId yet.
        const fromOwner = state.hostId
          ? String(m.from) === String(state.hostId)
          : String(m.from) === String(ownerId());
        if (!fromOwner) return;
        noteHost(m.from);

        if (d.type === "GTW_STATE") {
          const prevTurn = state.turn;
          const prevPhase = state.phase;
          if (d.profiles && typeof d.profiles === "object") {
            for (const [k, v] of Object.entries(d.profiles)) {
              state.profiles[k] = {
                name: v?.name || state.profiles[k]?.name || "",
                avatar: v?.avatar || state.profiles[k]?.avatar || ""
              };
            }
          }
          state.players = Array.isArray(d.players) ? d.players.map(String) : [];
          state.turn = Number(d.turn) || 0;
          state.phase = d.phase || "lobby";
          state.lastReveal = d.lastReveal || null;
          state.ratings = d.ratings || {};
          state.scores = d.scores || {};
          state.settings = d.settings || { allowSelfRate: false };

          // FIX #46: always recompute myRating from authoritative ratings.
          state.myRating = state.ratings[myId()] !== undefined ? state.ratings[myId()] : null;

          // FIX #14: clear leftover input on turn change.
          if (state.turn !== prevTurn || (state.phase === "word" && prevPhase !== "word")) {
            $("secretWord").value = "";
          }
          // FIX #50/#52: only keep a secret word if it belongs to the current turn.
          if (state.secretWordTurn !== state.turn) {
            state.secretWord = null;
            state.secretWordTurn = -1;
          }
          // FIX #6: if I was removed from players, reflect it.
          if (!state.players.includes(myId())) {
            // still render; host will sync
          }
          render();
        } else if (d.type === "GTW_PRIVATE_WORD") {
          // FIX #50/#52: accept and tag by turn; don't require isMyTurn() yet.
          const t = Number.isInteger(d.turn) ? d.turn : state.turn;
          state.secretWord = String(d.word || "");
          state.secretWordTurn = t;
          render();
        }
      }
    }
  }

  window.addEventListener("message", handle);
  // FIX #72: send READY to the default origin; if actual origin differs, the
  // first ME message will teach us and subsequent sends use the learned origin.
  window.parent.postMessage({ cmd: "READY" }, DEFAULT_ORIGIN);

  $("scoreToggle").onclick = () => { state.showScore = !state.showScore; render(); };
  $("settingsToggle").onclick = () => { if (!isHost()) return; state.showSettings = !state.showSettings; render(); };
  $("submitWord").onclick = submitWord;
  $("secretWord").addEventListener("keydown", e => { if (e.key === "Enter") submitWord(); });
  $("markGuessed").onclick = markGuessed;
  $("startGame").onclick = start;

  // FIX #57: always allow host to advance in rate (force if not all in).
  $("nextTurn").onclick = () => {
    if (!isHost() || state.phase !== "rate") return;
    if (!allRatingsIn()) {
      const ok = window.confirm("Not everyone has rated yet. Force next player?");
      if (!ok) return;
    }
    advanceTurn(false);
  };

  // FIX #26: allow skip in rate too (force past a stuck rater).
  $("skipTurn").onclick = () => {
    if (!isHost()) return;
    if (state.phase === "rate") {
      const ok = window.confirm("Skip this round? Unrated players will not score.");
      if (!ok) return;
      advanceTurn(true);
      return;
    }
    if (state.phase === "word" || state.phase === "clue") advanceTurn(true);
  };

  // FIX #55: live settings updates on host.
  $("allowSelfRate").addEventListener("change", () => {
    if (!isHost()) return;
    state.settings.allowSelfRate = $("allowSelfRate").checked;
    broadcast();
    render();
  });
})();