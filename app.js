(() => {
  "use strict";
  const ORIGIN = "https://www.free4talk.com";
  const $ = id => document.getElementById(id);

  const state = {
    me: null,
    role: null,
    participants: [],
    ready: false,
    players: [],
    turn: 0,
    phase: "lobby",
    secretWord: null,
    ratings: {},
    myRating: null,
    scores: {},
    settings: { allowSelfRate: false },
    showScore: false,
    showSettings: false
  };

  const isHost = () => state.role === "OWNER";
  const myId = () => String(state.me || "");
  const ownerId = () => state.participants.find(p => p.role === "OWNER")?.id;
  const ids = () => state.participants.map(p => String(p.id)).filter(Boolean);
  const findParticipant = id => state.participants.find(x => String(x.id) === String(id));
  const playerName = id => {
    const p = findParticipant(id);
    return p?.name || p?.username || p?.displayName || ("Player " + String(id).slice(-4));
  };
  const playerAvatar = id => {
    const p = findParticipant(id);
    return p?.avatar || p?.avatarUrl || p?.photo || p?.picture || p?.image || "";
  };
  const currentId = () => state.players[state.turn] || null;
  const currentName = () => currentId() ? playerName(currentId()) : "Waiting…";
  const isMyTurn = () => String(currentId()) === myId();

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
        const fallback = document.createElement("div");
        fallback.className = `avatar ${size}`.trim();
        fallback.textContent = (name[0] || "?").toUpperCase();
        img.replaceWith(fallback);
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
      ratings: state.ratings,
      scores: state.scores,
      settings: state.settings
    };
  }

  function broadcast() {
    if (!isHost()) return;
    for (const id of ids()) if (id !== myId()) send(id, publicState());
  }

  function sendPrivateWord(to) {
    if (isHost() && to) send(to, { type: "GTW_PRIVATE_WORD", word: state.secretWord || "" });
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

  function renderScores() {
    const root = $("scoreRows");
    root.replaceChildren();
    const roomIds = Array.from(new Set([...state.players.map(String), ...ids()]));
    const rows = roomIds.map(id => {
      const s = state.scores[id] || { total: 0, count: 0 };
      const avg = s.count ? s.total / s.count : -1;
      return { id, total: s.total, count: s.count, avg };
    }).sort((a, b) => b.avg - a.avg || b.count - a.count || playerName(a.id).localeCompare(playerName(b.id)));

    rows.forEach((r, i) => {
      const row = document.createElement("div");
      row.className = "score-row";
      const rank = document.createElement("div");
      rank.className = "rank";
      rank.textContent = "#" + (i + 1);
      const sub = `${r.count} vote${r.count === 1 ? "" : "s"}`;
      const val = document.createElement("div");
      val.className = "score-value";
      val.textContent = r.count ? `${r.avg.toFixed(1)}/10` : "—";
      row.append(rank, makePerson(r.id, sub, "sm"), val);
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
    $("settingsToggle").textContent = state.showSettings ? "Hide settings" : "Settings";
    show("settingsToggle", isHost());
    show("scorePanel", state.showScore);
    show("settingsPanel", isHost() && state.showSettings);

    const total = state.players.length;
    $("roundLabel").textContent = state.phase === "lobby" ? "Lobby" : `Turn ${Math.min(state.turn + 1, total)}/${total}`;
    $("turnCounter").textContent = total ? `${state.turn + 1} of ${total}` : "—";

    const phaseText = {
      lobby: ["GET READY", "Waiting for host", "Host starts when everyone is in."],
      word: ["SECRET WORD", "Choose your word", "Word-owner submits a secret word."],
      clue: ["GIVE CLUES", "Describe your word", "Give spoken clues. Everyone else guesses aloud."],
      rate: ["RATE ROUND", "Rate the clues (1–10)", "Everyone except the word-owner rates this turn."],
      finished: ["DONE", "Game complete", "Host can start another game."]
    }[state.phase] || ["ROOM GAME", "Guess the word", ""];

    $("phaseEyebrow").textContent = phaseText[0];
    $("phaseTitle").textContent = phaseText[1];
    $("phaseHelp").textContent = phaseText[2];

    const card = $("currentPlayerCard");
    card.replaceChildren(makePerson(currentId(), state.phase === "lobby" ? "Up next" : "Word-owner", "lg"));

    show("wordSubmitArea", state.phase === "word" && isMyTurn());
    show("clueArea", state.phase === "clue");
    show("privateWordBox", state.phase === "clue" && isMyTurn() && !!state.secretWord);
    $("privateWord").textContent = state.secretWord || "";
    $("clueStatus").textContent = isMyTurn()
      ? "Give clues aloud. Don't say or spell the word."
      : `${currentName()} is giving clues. Guess aloud!`;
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
      : (canRate ? "Choose one rating." : "Word-owner cannot rate their own turn.");

    show("hostActions", isHost());
    show("startGame", isHost() && (state.phase === "lobby" || state.phase === "finished"));
    show("nextTurn", isHost() && state.phase === "rate" && allRatingsIn());
    show("skipTurn", isHost() && (state.phase === "word" || state.phase === "clue"));
    $("startGame").disabled = state.players.length < 2;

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
    if (!state.players.includes(String(from))) return;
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

  function advanceTurn() {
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
      setStatus(isHost() ? "Host" : "Joined");
    } else if (m.cmd === "PARTICIPANT_LIST") {
      state.participants = Array.isArray(m.data) ? m.data : [];
      if (isHost()) { refreshRoster(); broadcast(); render(); }
      else if (state.me) { sendHost({ type: "GTW_REQUEST" }); render(); }
    } else if (m.cmd === "READY") {
      if (!state.me) {
        $("fatal").textContent = "Free4Talk did not provide a participant ID. Reopen the app.";
        show("fatal", true);
        return;
      }
      state.ready = true;
      if (isHost()) refreshRoster();
      setStatus(isHost() ? "Host ready" : "Connected");
      render();
    } else if (m.cmd === "MESSAGE") {
      const d = m.data || {};
      if (isHost()) {
        if (!state.participants.some(p => String(p.id) === String(m.from))) return;
        if (d.type === "GTW_WORD") acceptWord(m.from, d.word);
        else if (d.type === "GTW_GUESSED" && String(m.from) === String(currentId())) finishClue();
        else if (d.type === "GTW_RATE") acceptRating(String(m.from), Number(d.rating));
        else if (d.type === "GTW_REQUEST") {
          send(m.from, publicState());
          if (String(m.from) === String(currentId()) && state.secretWord) sendPrivateWord(m.from);
        }
      } else if (String(m.from) === String(ownerId())) {
        if (d.type === "GTW_STATE") {
          const prevTurn = state.turn;
          const prevPhase = state.phase;
          state.players = Array.isArray(d.players) ? d.players.map(String) : [];
          state.turn = Number(d.turn) || 0;
          state.phase = d.phase || "lobby";
          state.ratings = d.ratings || {};
          state.scores = d.scores || {};
          state.settings = d.settings || { allowSelfRate: false };
          if (state.turn !== prevTurn || state.phase === "word" && prevPhase !== "word") {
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
  $("settingsToggle").onclick = () => { if (!isHost()) return; state.showSettings = !state.showSettings; render(); };
  $("submitWord").onclick = submitWord;
  $("secretWord").addEventListener("keydown", e => { if (e.key === "Enter") submitWord(); });
  $("markGuessed").onclick = markGuessed;
  $("startGame").onclick = start;
  $("nextTurn").onclick = () => { if (isHost() && state.phase === "rate" && allRatingsIn()) advanceTurn(); };
  $("skipTurn").onclick = () => { if (isHost() && (state.phase === "word" || state.phase === "clue")) advanceTurn(); };
})();