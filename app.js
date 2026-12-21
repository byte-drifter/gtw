(() => {
  "use strict";
  const ORIGIN = "https://www.free4talk.com";
  const PROFILE_KEY = "gtw_my_profile_v1";
  const $ = id => document.getElementById(id);

  function loadSavedProfile() {
    try { return JSON.parse(localStorage.getItem(PROFILE_KEY) || "{}"); }
    catch { return {}; }
  }

  const state = {
    me: null,
    role: null,
    participants: [],
    profiles: {},
    savedProfile: loadSavedProfile(),
    ready: false,
    players: [],
    turn: 0,
    phase: "lobby",
    secretWord: null,
    lastReveal: null,
    ratings: {},
    myRating: null,
    scores: {},
    settings: { allowSelfRate: true },
    showScore: false,
    showProfile: false,
    showSettings: false
  };

  const isHost = () => state.role === "OWNER";
  const myId = () => String(state.me || "");
  const ownerId = () => state.participants.find(p => p.role === "OWNER")?.id;
  const ids = () => {
    const set = new Set(state.participants.map(p => String(p.id)).filter(Boolean));
    if (myId()) set.add(myId()); // host/self is always eligible as a room player
    return Array.from(set);
  };
  const findParticipant = id => state.participants.find(x => String(x.id) === String(id));
  const currentId = () => state.players[state.turn] || null;
  const isMyTurn = () => String(currentId()) === myId();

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

  function applySavedProfileToMe() {
    if (!myId()) return;
    const prev = state.profiles[myId()] || {};
    state.profiles[myId()] = {
      name: state.savedProfile.name || prev.name || "",
      avatar: state.savedProfile.avatar || prev.avatar || ""
    };
  }

  function playerName(id) {
    const key = String(id || "");
    const p = state.profiles[key];
    if (p?.name) return p.name;
    const found = pickField(findParticipant(key), ["name", "displayName", "display_name", "fullName", "username", "nick"]);
    return found || (key ? `Player ${key.slice(-4)}` : "Waiting…");
  }

  function playerAvatar(id) {
    const key = String(id || "");
    return state.profiles[key]?.avatar || pickField(findParticipant(key), ["avatar", "avatarUrl", "avatar_url", "photo", "photoUrl", "picture", "image"]);
  }

  const send = (to, data) => {
    if (to) window.parent.postMessage({ cmd: "MESSAGE", protocol: "TCP", to, data }, ORIGIN);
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
      players: state.players,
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

  function sendPrivateWord(to) {
    if (isHost() && to) send(to, { type: "GTW_PRIVATE_WORD", word: state.secretWord || "" });
  }

  function announceProfile() {
    if (!myId()) return;
    applySavedProfileToMe();
    const mine = state.profiles[myId()] || {};
    if (isHost()) {
      broadcast();
      render();
    } else {
      sendHost({ type: "GTW_HELLO", id: myId(), name: mine.name || "", avatar: mine.avatar || "" });
    }
  }

  function refreshRoster() {
    if (!isHost()) return;
    if (state.phase === "lobby" || state.phase === "finished") {
      state.players = ids();
      if (state.turn >= state.players.length) state.turn = 0;
    }
  }

  function allRatingsIn() {
    const eligible = state.players.filter(id => state.settings.allowSelfRate || String(id) !== String(currentId()));
    return eligible.every(id => state.ratings[String(id)] !== undefined);
  }

  function renderRoomPlayers() {
    const root = $("roomPlayers");
    root.replaceChildren();
    const roomIds = Array.from(new Set([...state.players.map(String), ...ids()]));
    $("roomCount").textContent = String(roomIds.length);
    const activeId = String(currentId() || "");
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

  function render() {
    show("app", state.ready);
    show("setup", !state.ready);
    $("scoreToggle").textContent = state.showScore ? "Hide scoreboard" : "Scoreboard";
    $("profileToggle").textContent = state.showProfile ? "Hide profile" : "My profile";
    $("settingsToggle").textContent = state.showSettings ? "Hide settings" : "Settings";
    show("settingsToggle", isHost());
    show("profilePanel", state.showProfile);
    show("scorePanel", state.showScore);
    show("settingsPanel", isHost() && state.showSettings);

    const total = state.players.length;
    $("roundLabel").textContent = state.phase === "lobby" ? "Lobby" : `Turn ${Math.min(state.turn + 1, total)}/${total}`;
    $("turnCounter").textContent = total ? `${state.turn + 1} of ${total}` : "—";

    const phaseText = {
      lobby: ["GET READY", "Waiting for host", "Host starts when everyone is in."],
      word: ["SECRET WORD", "Choose your word", "Word-owner submits a secret word."],
      clue: ["GIVE CLUES", "Describe your word", "Give spoken clues. Everyone else guesses aloud."],
      rate: ["RATE ROUND", "Word revealed — rate the clues", "Rate this turn from 1 to 10."],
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
      b.textContent = n;
      b.className = state.myRating === n ? "chosen" : "";
      b.disabled = !canRate || state.myRating !== null;
      b.onclick = () => submitRating(n);
      rate.append(b);
    }
    $("ratingStatus").textContent = state.myRating !== null
      ? `Your rating: ${state.myRating}/10`
      : (canRate ? "Choose one rating." : "Self-rating is disabled in Settings.");

    show("hostActions", isHost());
    show("startGame", isHost() && (state.phase === "lobby" || state.phase === "finished"));
    show("nextTurn", isHost() && state.phase === "rate" && allRatingsIn());
    show("skipTurn", isHost() && (state.phase === "word" || state.phase === "clue"));
    $("startGame").disabled = state.players.length < 2;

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
    state.lastReveal = null;
    state.ratings = {};
    state.myRating = null;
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
    state.lastReveal = null;
    state.phase = "clue";
    if (String(from) !== myId()) sendPrivateWord(from);
    broadcast();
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
    const key = String(from);
    if (!isHost() || state.phase !== "rate" || !Number.isInteger(n) || n < 1 || n > 10) return;
    if (!state.players.map(String).includes(key)) return;
    if (!state.settings.allowSelfRate && key === String(currentId())) return;
    if (state.ratings[key] !== undefined) return;
    state.ratings[key] = n;
    const owner = String(currentId());
    const s = state.scores[owner] || { total: 0, count: 0 };
    s.total += n;
    s.count++;
    state.scores[owner] = s;
    if (key === myId()) state.myRating = n;
    broadcast();
    render();
  }

  function advanceTurn(skip = false) {
    if (skip && state.phase === "clue" && state.secretWord) {
      state.lastReveal = { ownerId: String(currentId()), word: state.secretWord };
    }
    state.turn++;
    state.secretWord = null;
    state.ratings = {};
    state.myRating = null;
    if (state.turn >= state.players.length) {
      state.phase = "finished";
      state.turn = Math.max(0, state.players.length - 1);
    } else {
      state.phase = "word";
    }
    broadcast();
    render();
  }

  function handle(event) {
    if (event.source !== window.parent || event.origin !== ORIGIN) return;
    const m = event.data;
    if (!m || typeof m !== "object") return;

    if (m.cmd === "ME") {
      state.me = m.data?.id;
      state.role = m.data?.role;
      ingestProfile(m.data);
      applySavedProfileToMe();
      setStatus(isHost() ? "Host" : "Joined");
      announceProfile();
    } else if (m.cmd === "PARTICIPANT_LIST") {
      state.participants = Array.isArray(m.data) ? m.data : [];
      state.participants.forEach(ingestProfile);
      applySavedProfileToMe();
      if (isHost()) { refreshRoster(); broadcast(); render(); }
      else if (state.me) { announceProfile(); sendHost({ type: "GTW_REQUEST" }); render(); }
    } else if (m.cmd === "READY") {
      if (!state.me) {
        $("fatal").textContent = "Free4Talk did not provide a participant ID. Reopen the app.";
        show("fatal", true);
        return;
      }
      state.ready = true;
      if (isHost()) refreshRoster();
      setStatus(isHost() ? "Host ready" : "Connected");
      announceProfile();
      render();
    } else if (m.cmd === "MESSAGE") {
      const d = m.data || {};
      if (isHost()) {
        const fromKey = String(m.from);
        if (!state.participants.some(p => String(p.id) === fromKey) && fromKey !== myId()) return;
        if (d.type === "GTW_HELLO") {
          state.profiles[fromKey] = {
            name: String(d.name || "").trim() || state.profiles[fromKey]?.name || "",
            avatar: String(d.avatar || "").trim() || state.profiles[fromKey]?.avatar || ""
          };
          broadcast();
          render();
        } else if (d.type === "GTW_WORD") acceptWord(fromKey, d.word);
        else if (d.type === "GTW_GUESSED" && fromKey === String(currentId())) finishClue();
        else if (d.type === "GTW_RATE") acceptRating(fromKey, Number(d.rating));
        else if (d.type === "GTW_REQUEST") {
          send(m.from, publicState());
          if (fromKey === String(currentId()) && state.secretWord) sendPrivateWord(m.from);
        }
      } else if (String(m.from) === String(ownerId())) {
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
          applySavedProfileToMe();
          state.players = Array.isArray(d.players) ? d.players.map(String) : [];
          state.turn = Number(d.turn) || 0;
          state.phase = d.phase || "lobby";
          state.lastReveal = d.lastReveal || null;
          state.ratings = d.ratings || {};
          state.scores = d.scores || {};
          state.settings = d.settings || { allowSelfRate: true };
          if (state.turn !== prevTurn || (state.phase === "word" && prevPhase !== "word")) {
            state.secretWord = null;
            state.myRating = null;
          }
          if (state.ratings[myId()] !== undefined) state.myRating = state.ratings[myId()];
          render();
        } else if (d.type === "GTW_PRIVATE_WORD" && isMyTurn()) {
          state.secretWord = String(d.word || "");
          render();
        }
      }
    }
  }

  window.addEventListener("message", handle);
  window.parent.postMessage({ cmd: "READY" }, ORIGIN);

  $("scoreToggle").onclick = () => { state.showScore = !state.showScore; render(); };
  $("profileToggle").onclick = () => {
    state.showProfile = !state.showProfile;
    if (state.showProfile) {
      $("myNameInput").value = state.savedProfile.name || state.profiles[myId()]?.name || "";
      $("myAvatarInput").value = state.savedProfile.avatar || state.profiles[myId()]?.avatar || "";
    }
    render();
  };
  $("saveProfile").onclick = () => {
    state.savedProfile = {
      name: $("myNameInput").value.trim().slice(0, 32),
      avatar: $("myAvatarInput").value.trim()
    };
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(state.savedProfile)); } catch {}
    state.showProfile = false;
    announceProfile();
  };
  $("settingsToggle").onclick = () => { if (!isHost()) return; state.showSettings = !state.showSettings; render(); };
  $("submitWord").onclick = submitWord;
  $("secretWord").addEventListener("keydown", e => { if (e.key === "Enter") submitWord(); });
  $("markGuessed").onclick = markGuessed;
  $("startGame").onclick = start;
  $("nextTurn").onclick = () => { if (isHost() && state.phase === "rate" && allRatingsIn()) advanceTurn(false); };
  $("skipTurn").onclick = () => { if (isHost() && (state.phase === "word" || state.phase === "clue")) advanceTurn(true); };
})();