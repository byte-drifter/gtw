(function () {
  'use strict';

  var ALLOWED_PARENT_ORIGINS = ['https://www.free4talk.com', 'https://free4talk.com'];
  function detectParentOrigin() {
    var candidates = [];
    try { if (document.referrer) candidates.push(new URL(document.referrer).origin); } catch (e) {}
    try {
      if (window.location.ancestorOrigins && window.location.ancestorOrigins.length) {
        candidates.push(window.location.ancestorOrigins[0]);
      }
    } catch (e) {}
    for (var i = 0; i < candidates.length; i++) {
      if (ALLOWED_PARENT_ORIGINS.indexOf(candidates[i]) !== -1) return candidates[i];
    }
    return 'https://www.free4talk.com';
  }
  var PARENT_ORIGIN = detectParentOrigin();

  // ---------- small DOM helpers ----------
  function $(id) { return document.getElementById(id); }
  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }
  function setText(el, t) { el.textContent = t; }

  // ---------- refs ----------
  var el = {
    connection: $('connection'),
    eventNotice: $('eventNotice'),
    setup: $('setup'),
    fatal: $('fatal'),
    app: $('app'),
    scoreToggle: $('scoreToggle'),
    settingsToggle: $('settingsToggle'),
    roundLabel: $('roundLabel'),
    scorePanel: $('scorePanel'),
    scoreRows: $('scoreRows'),
    gamePanel: $('gamePanel'),
    phaseEyebrow: $('phaseEyebrow'),
    phaseTitle: $('phaseTitle'),
    turnCounter: $('turnCounter'),
    turnCard: $('turnCard'),
    turnBadge: $('turnBadge'),
    currentAvatar: $('currentAvatar'),
    currentPlayer: $('currentPlayer'),
    phaseHelp: $('phaseHelp'),
    wordSubmitArea: $('wordSubmitArea'),
    secretWordInput: $('secretWord'),
    submitWordBtn: $('submitWord'),
    clueArea: $('clueArea'),
    privateWordBox: $('privateWordBox'),
    privateWord: $('privateWord'),
    clueStatus: $('clueStatus'),
    guessControls: $('guessControls'),
    markGuessedBtn: $('markGuessed'),
    ratingArea: $('ratingArea'),
    ratingButtons: $('ratingButtons'),
    ratingStatus: $('ratingStatus'),
    betweenArea: $('betweenArea'),
    betweenText: $('betweenText'),
    revealWordBox: $('revealWordBox'),
    revealWord: $('revealWord'),
    hostActions: $('hostActions'),
    startGameBtn: $('startGame'),
    nextTurnBtn: $('nextTurn'),
    skipTurnBtn: $('skipTurn'),
    settingsPanel: $('settingsPanel'),
    turnOrderSelect: $('turnOrder'),
    allowSelfRate: $('allowSelfRate'),
    resetScoresBtn: $('resetScores'),
    roster: $('roster'),
    playerList: $('playerList'),
    playerCount: $('playerCount'),
    startHint: $('startHint'),
    themeToggle: $('themeToggle')
  };

  // ---------- theme ----------
  (function initTheme() {
    var saved = null;
    try { saved = localStorage.getItem('gtw-theme'); } catch (e) {}
    var theme = saved === 'dark' || saved === 'light' ? saved : 'light';
    applyTheme(theme);
    el.themeToggle.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try { localStorage.setItem('gtw-theme', next); } catch (e) {}
    });
  })();
  function applyTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      el.themeToggle.setAttribute('aria-pressed', 'true');
      el.themeToggle.setAttribute('aria-label', 'Switch to light theme');
      el.themeToggle.title = 'Switch to light theme';
    } else {
      document.documentElement.removeAttribute('data-theme');
      el.themeToggle.setAttribute('aria-pressed', 'false');
      el.themeToggle.setAttribute('aria-label', 'Switch to dark theme');
      el.themeToggle.title = 'Switch to dark theme';
    }
  }

  // ---------- per-viewer "hide this player" preference ----------
  // Purely local/cosmetic — lets each viewer declutter their own Room Players
  // list without touching game state, scoring or sync for anyone else.
  var hiddenPlayers = loadHiddenPlayers();
  function loadHiddenPlayers() {
    try {
      var raw = localStorage.getItem('gtw-hidden-players');
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(function (x) { return typeof x === 'string'; }) : [];
    } catch (e) { return []; }
  }
  function saveHiddenPlayers() {
    try { localStorage.setItem('gtw-hidden-players', JSON.stringify(hiddenPlayers)); } catch (e) {}
  }
  function isPlayerHidden(id) { return hiddenPlayers.indexOf(id) !== -1; }
  function togglePlayerHidden(id) {
    var i = hiddenPlayers.indexOf(id);
    if (i === -1) hiddenPlayers.push(id); else hiddenPlayers.splice(i, 1);
    saveHiddenPlayers();
    renderPlayerList();
  }

  // ---------- state ----------
  var state = {
    me: null,          // {id, role}
    participants: [],  // app-session participants from PARTICIPANT_LIST
    participantListReceived: false,
    free4talkReady: false,
    gotMe: false,
    ready: false,
    requestedSync: false,
    players: [],        // ids in turn order, host-maintained roster of in-game players
    turn: 0,
    phase: 'lobby',      // lobby | word | clue | rate | between | finished
    secretWord: '',
    revealedWord: '',
    wordSubmitted: false,
    ratings: {},         // raterId -> value, for the current turn
    myRating: null,
    ratedBy: [],
    scores: {},          // playerId -> {total, rounds}
    settings: { allowSelfRate: false, turnOrder: 'joined' },
    showScore: false,
    showSettings: false,
    skipArmed: false,
    resetArmed: false
  };

  var skipWatchHandle = null;
  var SKIP_GRACE_MS = 4000; // how long we wait after a departure is detected before auto-advancing

  function normalizeId(id) {
    return id === undefined || id === null || id === '' ? null : String(id);
  }
  function participantId(p) {
    if (!p || typeof p !== 'object') return normalizeId(p);
    return normalizeId(p.id != null ? p.id : (p.userId != null ? p.userId : (p.user_id != null ? p.user_id : (p.participantId != null ? p.participantId : p.participant_id))));
  }
  function normalizeRole(role) { return String(role || '').trim().toUpperCase(); }
  function isHost() { return !!(state.me && (state.me.role === 'OWNER' || state.me.role === 'HOST' || state.me.isOwner === true)); }
  function myId() { return state.me ? normalizeId(state.me.id) : null; }
  function ownerId() {
    if (isHost()) return myId();
    var found = state.participants.find(function (p) { return p.role === 'OWNER' || p.role === 'HOST'; });
    return found ? participantId(found) : null;
  }
  function currentIds() {
    var ids = [];
    var self = myId();
    if (self) ids.push(self); // Always include the app owner/current user.
    state.participants.forEach(function (p) {
      var id = participantId(p);
      if (id && ids.indexOf(id) === -1) ids.push(id);
    });
    return ids;
  }
  function isPresent(id) { id = normalizeId(id); return !!id && currentIds().indexOf(id) !== -1; }

  // ---------- postMessage plumbing ----------
  function post(msg) {
    try { window.parent.postMessage(msg, PARENT_ORIGIN); return true; } catch (e) { return false; }
  }
  function send(toIds, data) {
    // Single multicast call: Free4Talk accepts a pipe-joined list of recipient ids.
    var list = Array.isArray(toIds) ? toIds : [toIds];
    list = list.filter(Boolean);
    if (!list.length) return;
    post({ cmd: 'MESSAGE', protocol: 'TCP', to: list.join('|'), data: data });
  }
  function broadcastToOthers(data) {
    var others = currentIds().filter(function (id) { return id !== myId(); });
    send(others, data);
  }

  function profileUrl(type, id, extra) {
    var u = 'https://www.free4talk.com/external-app-client.html?type=' + type + '&id=' + encodeURIComponent(id);
    return extra ? u + extra : u;
  }
  function makeFrame(src, w, h, title) {
    var f = document.createElement('iframe');
    f.src = src;
    f.width = w; f.height = h;
    f.title = title || 'Free4Talk participant profile';
    f.setAttribute('frameborder', '0');
    f.setAttribute('scrolling', 'no');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    f.setAttribute('loading', 'eager');
    f.style.display = 'block';
    f.style.width = w + 'px';
    f.style.height = h + 'px';
    f.style.maxWidth = '100%';
    f.style.border = '0';
    f.style.background = 'transparent';
    return f;
  }
  function mountAvatar(container, id) {
    container.innerHTML = '';
    id = normalizeId(id);
    if (!id) return;
    // Free4Talk's documented profile client renders the actual room avatar.
    // Pass its supported layout parameters as well as sizing the outer iframe.
    var src = profileUrl('avatar', id, '&width=40px&height=40px&maxWidth=40px&maxHeight=40px&overflow=hidden');
    container.appendChild(makeFrame(src, 40, 40, 'Free4Talk profile picture'));
  }
  function mountName(container, id) {
    container.innerHTML = '';
    id = normalizeId(id);
    if (!id) { container.textContent = 'Waiting…'; return; }
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var nameColor = dark ? '%23e8ecf2' : '%231f2630';
    var extra = '&fontSize=14px&fontWeight=600&lineHeight=22px&width=160px&height=22px&color=' + nameColor + '&overflow=hidden';
    container.appendChild(makeFrame(profileUrl('name', id, extra), 160, 22, 'Free4Talk participant name'));
  }

  // ---------- connection lifecycle ----------
  window.addEventListener('message', handleMessage);
  post({ cmd: 'READY' });

  function handleMessage(event) {
    if (event.source !== window.parent || ALLOWED_PARENT_ORIGINS.indexOf(event.origin) === -1) return;
    var m = event.data || {};
    switch (m.cmd) {
      case 'ME': onMe(m); break;
      case 'READY': onFree4TalkReady(); break;
      case 'PARTICIPANT_LIST': onParticipantList(m); break;
      case 'DISPLAY_MODE': onDisplayMode(m); break;
      case 'MESSAGE': onPeerMessage(m); break;
    }
  }

  function onMe(m) {
    // Integration-Protocol.md defines ME participant details in message.data:
    // { cmd: 'ME', data: { id, role } }. Accept top-level fields too for
    // compatibility with wrappers that flatten the payload.
    var info = (m && m.data && typeof m.data === 'object' && !Array.isArray(m.data)) ? m.data : (m || {});
    var wasHost = isHost();
    state.me = {
      id: normalizeId(info.id != null ? info.id : (info.userId != null ? info.userId : info.user_id)),
      role: normalizeRole(info.role != null ? info.role : info.type),
      isOwner: info.isOwner === true || info.owner === true
    };
    state.gotMe = !!state.me.id;
    // ME confirms that Free4Talk has initialized this app instance.
    // READY is sent by the app to the parent; do not wait for a second
    // inbound READY event before enabling the game.
    state.free4talkReady = true;
    clearTimeout(handshakeTimer);
    if (!state.me.id) {
      setText(el.connection, 'Connected, but participant ID is missing');
      el.connection.className = 'status err';
    } else {
      setText(el.connection, 'Connected');
      el.connection.className = 'status live';
    }
    hide(el.setup);
    show(el.app);
    if (isHost()) {
      el.settingsToggle.classList.remove('hidden');
      el.hostActions.classList.remove('hidden');
    }
    if (!wasHost && !isHost() && !state.requestedSync) {
      // Ask the host for the current game state exactly once after boot.
      state.requestedSync = true;
      requestSyncSoon();
    }
    render();
  }

  function onFree4TalkReady() {
    // Optional compatibility event. ME is the actual identity/initialization
    // signal and is sufficient to unlock the app.
    state.free4talkReady = true;
    clearTimeout(handshakeTimer);
    if (state.gotMe) {
      hide(el.setup);
      show(el.app);
      hide(el.fatal);
      render();
    }
  }

  // Free4Talk's protocol sends ME, PARTICIPANT_LIST, DISPLAY_MODE, then READY.
  // Show a useful diagnostic if that handshake never arrives.
  var handshakeTimer = setTimeout(function () {
    if (!state.gotMe) {
      setText(el.setup, 'Free4Talk identity message (ME) was not received. Close and reopen this External App. If it continues, check the app iframe integration and parent origin.');
      el.setup.classList.add('error');
    }
  }, 7000);

  function requestSyncSoon() {
    // The host may not have processed our ME/PARTICIPANT_LIST yet; a short
    // delay plus a couple of retries covers that without resending forever.
    var attempts = 0;
    var tryOnce = function () {
      attempts++;
      if (isHost() || !ownerId()) {
        if (attempts < 5) setTimeout(tryOnce, 800);
        return;
      }
      send(ownerId(), { type: 'GTW_REQUEST' });
      if (attempts < 3) setTimeout(tryOnce, 1500);
    };
    tryOnce();
  }

  function onParticipantList(m) {
    // The official protocol supplies PARTICIPANT_LIST as an array in `data`.
    // Accept `participants` as well for compatibility with older wrappers.
    var incoming = Array.isArray(m.participants) ? m.participants : (Array.isArray(m.data) ? m.data : []);
    state.participantListReceived = true;
    var seen = {};
    state.participants = incoming.map(function (p) {
      var id = participantId(p);
      if (!id || id === myId() || seen[id]) return null;
      seen[id] = true;
      return { id: id, role: normalizeRole(p && (p.role || p.type)) || 'GUEST' };
    }).filter(Boolean);
    if (isHost()) hostHandleRosterChange();
    render();
  }

  function onDisplayMode(m) {
    var mode = m.mode || m.data;
    document.body.classList.toggle('minimized', mode === 'MINIMIZED');
  }

  function onPeerMessage(m) {
    var from = normalizeId(m.from);
    var data = m.data || {};
    if (isHost()) {
      // Only trust messages from participants who are actually in the room right now.
      if (!isPresent(from)) return;
      switch (data.type) {
        case 'GTW_REQUEST': send(from, { type: 'GTW_STATE', state: publicState() }); break;
        case 'GTW_WORD': hostReceiveWord(from, data.word); break;
        case 'GTW_GUESSED': hostReceiveGuessed(from); break;
        case 'GTW_RATE': hostReceiveRating(from, data.value); break;
      }
    } else {
      if (normalizeId(from) !== normalizeId(ownerId())) return;
      switch (data.type) {
        case 'GTW_STATE': applyPublicState(data.state); break;
        case 'GTW_PRIVATE_WORD': applyPrivateWord(data.word); break;
      }
    }
  }

  // ---------- host: roster / turn management ----------
  function hostHandleRosterChange() {
    var present = currentIds();
    if (state.phase === 'lobby' || state.phase === 'finished') {
      // Safe to fully rebuild the player list from who's here right now.
      var existing = state.players.filter(function (id) { return present.indexOf(id) !== -1; });
      var added = present.filter(function (id) { return existing.indexOf(id) === -1; });
      state.players = existing.concat(added);
      broadcastState();
      return;
    }
    // Mid-round: don't silently drop players (it would break turn indices and
    // scores), but if the CURRENT word-owner has left, start the auto-skip clock.
    var currentId = state.players[state.turn];
    if (currentId && present.indexOf(currentId) === -1) {
      armAutoSkip();
    } else {
      clearAutoSkip();
    }
    broadcastState();
  }

  function armAutoSkip() {
    if (skipWatchHandle) return;
    skipWatchHandle = setTimeout(function () {
      skipWatchHandle = null;
      var currentId = state.players[state.turn];
      if (currentId && !isPresent(currentId)) {
        hostSkipTurn('left the room');
      }
    }, SKIP_GRACE_MS);
  }
  function clearAutoSkip() {
    if (skipWatchHandle) { clearTimeout(skipWatchHandle); skipWatchHandle = null; }
  }

  function fisherYates(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function hostStart() {
    if (!isHost()) return;
    var pool = currentIds();
    if (!state.gotMe || pool.length < 2) { render(); return; }
    state.players = state.settings.turnOrder === 'random' ? fisherYates(pool) : pool.slice();
    state.turn = 0;
    beginTurn();
  }

  function beginTurn() {
    clearAutoSkip();
    state.phase = 'word';
    state.secretWord = '';
    state.revealedWord = '';
    state.wordSubmitted = false;
    state.ratings = {};
    state.myRating = null;
    state.ratedBy = [];
    var owner = state.players[state.turn];
    if (normalizeId(owner) === myId()) {
      // Host is the word-owner this round; nothing to relay to self.
    }
    broadcastState();
  }

  function hostReceiveWord(from, word) {
    if (state.phase !== 'word') return;
    var owner = state.players[state.turn];
    if (normalizeId(from) !== normalizeId(owner)) return;
    state.secretWord = String(word || '').trim().slice(0, 50);
    if (!state.secretWord) return;
    state.wordSubmitted = true;
    state.phase = 'clue';
    broadcastState();
    send(owner, { type: 'GTW_PRIVATE_WORD', word: state.secretWord });
  }

  function hostReceiveGuessed(from) {
    if (state.phase !== 'clue') return;
    var owner = state.players[state.turn];
    if (normalizeId(from) !== normalizeId(owner)) return; // only the word-owner confirms a correct guess
    state.phase = 'rate';
    state.ratings = {};
    broadcastState();
  }

  function hostReceiveRating(from, value) {
    if (state.phase !== 'rate') return;
    var owner = state.players[state.turn];
    var n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 10) return;
    if (normalizeId(from) === normalizeId(owner) && !state.settings.allowSelfRate) return;
    state.ratings[normalizeId(from)] = n;
    maybeFinishRating();
    broadcastState();
  }

  function maybeFinishRating() {
    var owner = state.players[state.turn];
    var voters = currentIds().filter(function (id) {
      return id !== owner || state.settings.allowSelfRate;
    });
    var have = Object.keys(state.ratings).filter(function (id) { return voters.indexOf(id) !== -1; });
    if (voters.length && have.length >= voters.length) {
      finishRound();
    }
  }

  function finishRound() {
    var owner = state.players[state.turn];
    var values = Object.keys(state.ratings).map(function (k) { return state.ratings[k]; });
    var avg = values.length ? values.reduce(function (a, b) { return a + b; }, 0) / values.length : 0;
    if (!state.scores[owner]) state.scores[owner] = { total: 0, rounds: 0 };
    state.scores[owner].total += avg;
    state.scores[owner].rounds += 1;
    state.phase = 'between';
    broadcastState();
  }

  function hostNextTurn() {
    if (!isHost()) return;
    if (state.turn + 1 >= state.players.length) {
      state.phase = 'finished';
      broadcastState();
      return;
    }
    state.turn += 1;
    beginTurn();
  }

  function hostSkipTurn(reason) {
    if (!isHost()) return;
    clearAutoSkip();
    if (state.turn + 1 >= state.players.length) {
      state.phase = 'finished';
      broadcastState();
      return;
    }
    state.turn += 1;
    beginTurn();
  }

  function hostResetScores() {
    if (!isHost()) return;
    state.scores = {};
    broadcastState();
  }

  // ---------- public state sync ----------
  function publicState() {
    return {
      players: state.players,
      turn: state.turn,
      phase: state.phase,
      revealedWord: (state.phase === 'between' || state.phase === 'finished') ? state.secretWord : '',
      wordSubmitted: state.wordSubmitted,
      ratedBy: Object.keys(state.ratings),
      scores: state.scores,
      settings: state.settings
    };
  }
  function broadcastState() {
    broadcastToOthers({ type: 'GTW_STATE', state: publicState() });
    render();
  }
  function applyPublicState(s) {
    if (!s) return;
    state.players = s.players || [];
    state.turn = s.turn || 0;
    state.phase = s.phase || 'lobby';
    state.revealedWord = (state.phase === 'between' || state.phase === 'finished') ? String(s.revealedWord || '') : '';
    state.wordSubmitted = !!s.wordSubmitted;
    state.scores = s.scores || {};
    state.settings = s.settings || state.settings;
    state.ratedBy = Array.isArray(s.ratedBy) ? s.ratedBy.map(normalizeId).filter(Boolean) : [];
    if (state.phase !== 'rate') { state.myRating = null; state.ratedBy = []; }
    render();
  }
  function applyPrivateWord(word) {
    state.secretWord = word || '';
    render();
  }

  // ---------- guest actions (host handles its own calls directly) ----------
  function submitMyWord() {
    var word = el.secretWordInput.value.trim();
    if (!word) return;
    if (isHost()) hostReceiveWord(myId(), word);
    else send(ownerId(), { type: 'GTW_WORD', word: word });
    el.secretWordInput.value = '';
  }
  function markGuessedByMe() {
    if (isHost()) hostReceiveGuessed(myId());
    else send(ownerId(), { type: 'GTW_GUESSED' });
  }
  function rate(value) {
    state.myRating = value;
    render();
    if (isHost()) hostReceiveRating(myId(), value);
    else send(ownerId(), { type: 'GTW_RATE', value: value });
  }

  // ---------- rendering ----------
  function render() {
    renderRoundLabel();
    renderTurnCard();
    renderPlayerList();
    renderPhase();
    renderScorePanel();
    renderSettingsPanel();
    renderHostActions();
  }

  function renderRoundLabel() {
    if (!state.players.length) { setText(el.roundLabel, 'Waiting for host'); return; }
    if (state.phase === 'finished') { setText(el.roundLabel, 'Game finished'); return; }
    setText(el.roundLabel, 'Round ' + (state.turn + 1) + ' / ' + state.players.length);
  }

  function renderTurnCard() {
    var owner = state.players[state.turn];
    mountAvatar(el.currentAvatar, owner);
    mountName(el.currentPlayer, owner);
    setText(el.turnCounter, state.players.length ? (state.turn + 1) + '/' + state.players.length : '—');
    var iAmOwner = !!(state.players.length && normalizeId(owner) === myId());
    if (el.turnCard) el.turnCard.classList.toggle('my-turn', iAmOwner);
    if (el.turnBadge) el.turnBadge.classList.toggle('hidden', !iAmOwner);
  }

  function renderPlayerList() {
    if (!el.playerList) return;
    var ids = state.players.length ? state.players.slice() : currentIds();
    // Ensure the host/current user is visible even if the server's participant
    // list omits the OWNER from its data array.
    var self = myId();
    if (self && ids.indexOf(self) === -1) ids.unshift(self);
    var currentOwner = state.players.length ? normalizeId(state.players[state.turn]) : null;
    el.playerList.innerHTML = '';
    setText(el.playerCount, ids.length + (ids.length === 1 ? ' player' : ' players'));
    ids.forEach(function (id) {
      var row = document.createElement('div');
      row.className = 'roster-item';
      var isCurrent = currentOwner && normalizeId(id) === currentOwner;
      if (isCurrent) row.classList.add('is-current');
      var hidden = isPlayerHidden(id);
      if (hidden) row.classList.add('is-hidden');

      if (hidden) {
        var label = document.createElement('div');
        label.className = 'roster-collapsed-label';
        label.textContent = 'Hidden player';
        row.appendChild(label);
      } else {
        var avatar = document.createElement('div');
        avatar.className = 'avatar-slot';
        avatar.style.width = '28px'; avatar.style.height = '28px';
        mountAvatar(avatar, id);
        var name = document.createElement('div');
        name.style.flex = '1';
        mountName(name, id);
        var pill = document.createElement('span');
        pill.className = 'pill' + (isCurrent ? ' current-pill' : '');
        pill.textContent = isCurrent ? 'DESCRIBING' : (normalizeId(id) === myId() || normalizeId(id) === normalizeId(ownerId()) ? 'HOST' : 'PLAYER');
        if (normalizeId(id) === myId()) pill.textContent += ' · YOU';
        row.appendChild(avatar);
        row.appendChild(name);
        row.appendChild(pill);
      }

      var hideBtn = document.createElement('button');
      hideBtn.type = 'button';
      hideBtn.className = 'player-hide-btn';
      hideBtn.title = hidden ? 'Show this player' : 'Hide this player (just for you)';
      hideBtn.setAttribute('aria-label', hideBtn.title);
      hideBtn.textContent = hidden ? '\u25C9' : '\u25CC'; // filled/empty dot as a simple eye-ish toggle
      hideBtn.addEventListener('click', function () { togglePlayerHidden(normalizeId(id)); });
      row.appendChild(hideBtn);

      el.playerList.appendChild(row);
    });
    if (isHost()) {
      if (!state.participantListReceived) setText(el.startHint, 'Connecting to the room participant list…');
      else if (ids.length < 2) setText(el.startHint, 'You are listed as HOST. At least one other person must open this External App before the game can start.');
      else setText(el.startHint, 'Ready to start — ' + ids.length + ' players are in this game.');
    } else {
      setText(el.startHint, 'The host will start when at least two players have joined this app.');
    }
  }

  function renderPhase() {
    hide(el.wordSubmitArea); hide(el.clueArea); hide(el.ratingArea); hide(el.betweenArea);
    hide(el.privateWordBox); hide(el.guessControls);
    if (el.revealWordBox) hide(el.revealWordBox);
    var owner = state.players[state.turn];
    var iAmOwner = normalizeId(owner) === myId();

    if (!state.players.length) {
      setText(el.phaseEyebrow, 'GET READY');
      setText(el.phaseTitle, 'Waiting for the host');
      setText(el.phaseHelp, 'The host will start the game when everyone is ready.');
      return;
    }

    switch (state.phase) {
      case 'word':
        setText(el.phaseEyebrow, 'ROUND ' + (state.turn + 1));
        setText(el.phaseTitle, iAmOwner ? 'Choose your secret word' : 'Choosing a word…');
        setText(el.phaseHelp, iAmOwner ? 'Only you can see this step.' : 'Waiting for the word-owner to pick a word.');
        if (iAmOwner) show(el.wordSubmitArea);
        break;
      case 'clue':
        setText(el.phaseEyebrow, 'ROUND ' + (state.turn + 1));
        setText(el.phaseTitle, 'Giving clues');
        setText(el.phaseHelp, iAmOwner ? 'Describe your word out loud without saying it.' : 'Listen and guess out loud!');
        show(el.clueArea);
        if (iAmOwner) {
          show(el.privateWordBox);
          setText(el.privateWord, state.secretWord || '•••');
          show(el.guessControls);
          setText(el.clueStatus, 'Describe your word. Tap below once someone guesses it.');
        } else {
          setText(el.clueStatus, 'The word-owner is giving clues. Shout out your guesses!');
        }
        break;
      case 'rate':
        setText(el.phaseEyebrow, 'ROUND ' + (state.turn + 1));
        setText(el.phaseTitle, 'Rate the round');
        setText(el.phaseHelp, 'Scores are based on everyone\u2019s rating.');
        show(el.ratingArea);
        renderRatingButtons(iAmOwner);
        break;
      case 'between':
        setText(el.phaseEyebrow, 'ROUND COMPLETE');
        setText(el.phaseTitle, 'Nice round!');
        setText(el.phaseHelp, isHost() ? 'Start the next player when ready.' : 'Waiting for the host to continue.');
        show(el.betweenArea);
        var sc = state.scores[owner];
        var avg = sc ? (sc.total / sc.rounds).toFixed(1) : '—';
        setText(el.betweenText, 'This round\u2019s average score: ' + avg + ' / 10');
        if (el.revealWordBox && (state.revealedWord || state.secretWord)) {
          setText(el.revealWord, state.revealedWord || state.secretWord);
          show(el.revealWordBox);
        }
        break;
      case 'finished':
        setText(el.phaseEyebrow, 'GAME OVER');
        setText(el.phaseTitle, 'Thanks for playing!');
        setText(el.phaseHelp, 'Check the scoreboard for final results.');
        show(el.betweenArea);
        setText(el.betweenText, 'The game has ended. Open the scoreboard to see everyone\u2019s average.');
        if (el.revealWordBox && (state.revealedWord || state.secretWord)) {
          setText(el.revealWord, state.revealedWord || state.secretWord);
          show(el.revealWordBox);
        }
        break;
    }
  }

  function renderRatingButtons(iAmOwner) {
    var canRate = !iAmOwner || state.settings.allowSelfRate;
    var alreadyRated = state.myRating !== null || state.ratedBy.indexOf(myId()) !== -1;
    el.ratingButtons.innerHTML = '';
    for (var i = 1; i <= 10; i++) {
      (function (n) {
        var b = document.createElement('button');
        b.textContent = String(n);
        b.disabled = !canRate || alreadyRated;
        if (state.myRating === n) b.classList.add('picked');
        b.addEventListener('click', function () { if (canRate && !alreadyRated) rate(n); });
        el.ratingButtons.appendChild(b);
      })(i);
    }
    setText(el.ratingStatus, canRate
      ? (state.myRating ? 'You rated this round ' + state.myRating + '/10.' : 'Tap a number to rate.')
      : 'The word-owner doesn\u2019t rate their own round.');
  }

  function renderScorePanel() {
    if (state.showScore) show(el.scorePanel); else hide(el.scorePanel);
    el.scoreToggle.classList.toggle('active', state.showScore);
    el.scoreToggle.setAttribute('aria-expanded', state.showScore ? 'true' : 'false');
    el.scoreRows.innerHTML = '';
    var ids = Array.from(new Set(Object.keys(state.scores).concat(state.players.length ? state.players : currentIds())));
    if (!ids.length) {
      var p = document.createElement('div');
      p.className = 'small muted';
      p.textContent = 'No rounds scored yet.';
      el.scoreRows.appendChild(p);
      return;
    }
    ids.sort(function (a, b) {
      var scoreA = state.scores[a] || { total: 0, rounds: 0 };
      var scoreB = state.scores[b] || { total: 0, rounds: 0 };
      if (!scoreA.rounds && scoreB.rounds) return 1;
      if (scoreA.rounds && !scoreB.rounds) return -1;
      if (!scoreA.rounds && !scoreB.rounds) return 0;
      return (scoreB.total / scoreB.rounds) - (scoreA.total / scoreA.rounds);
    });
    ids.forEach(function (id) {
      var row = document.createElement('div');
      row.className = 'score-row';
      var avatar = document.createElement('div');
      avatar.className = 'avatar-slot';
      mountAvatar(avatar, id);
      var name = document.createElement('div');
      name.className = 'name';
      mountName(name, id);
      var avg = document.createElement('div');
      avg.className = 'avg';
      var s = state.scores[id] || { total: 0, rounds: 0 };
      avg.textContent = s.rounds ? (s.total / s.rounds).toFixed(1) : '—';
      var rounds = document.createElement('div');
      rounds.className = 'rounds';
      rounds.textContent = s.rounds + (s.rounds === 1 ? ' round' : ' rounds');
      row.appendChild(avatar); row.appendChild(name); row.appendChild(avg); row.appendChild(rounds);
      el.scoreRows.appendChild(row);
    });
  }

  function renderSettingsPanel() {
    if (!isHost()) { hide(el.settingsPanel); return; }
    if (state.showSettings) show(el.settingsPanel); else hide(el.settingsPanel);
    el.settingsToggle.classList.toggle('active', state.showSettings);
    el.settingsToggle.setAttribute('aria-expanded', state.showSettings ? 'true' : 'false');
    el.turnOrderSelect.value = state.settings.turnOrder;
    el.allowSelfRate.checked = state.settings.allowSelfRate;
    el.resetScoresBtn.textContent = state.resetArmed ? 'Click again to confirm reset' : 'Reset scoreboard';
    el.roster.innerHTML = '';
    currentIds().forEach(function (id) {
      var row = document.createElement('div');
      row.className = 'roster-item';
      var avatar = document.createElement('div');
      avatar.className = 'avatar-slot';
      avatar.style.width = '22px'; avatar.style.height = '22px';
      mountAvatar(avatar, id);
      var name = document.createElement('div');
      name.style.flex = '1';
      mountName(name, id);
      var pill = document.createElement('span');
      pill.className = 'pill';
      pill.textContent = normalizeId(id) === myId() || normalizeId(id) === normalizeId(ownerId()) ? 'HOST' : 'PLAYER';
      row.appendChild(avatar); row.appendChild(name); row.appendChild(pill);
      el.roster.appendChild(row);
    });
  }

  function renderHostActions() {
    if (!isHost()) { hide(el.hostActions); return; }
    show(el.hostActions);
    var inLobby = state.phase === 'lobby' || !state.players.length;
    var finished = state.phase === 'finished';
    if (inLobby) {
      show(el.startGameBtn); hide(el.nextTurnBtn); hide(el.skipTurnBtn);
      el.startGameBtn.textContent = 'Start game';
      el.startGameBtn.disabled = !state.gotMe || currentIds().length < 2;
    } else if (finished) {
      hide(el.startGameBtn); hide(el.nextTurnBtn); hide(el.skipTurnBtn);
      show(el.startGameBtn);
      el.startGameBtn.textContent = 'Play again';
      el.startGameBtn.disabled = !state.gotMe || currentIds().length < 2;
    } else {
      hide(el.startGameBtn);
      if (state.phase === 'between') { show(el.nextTurnBtn); } else { hide(el.nextTurnBtn); }
      show(el.skipTurnBtn);
      el.skipTurnBtn.disabled = state.phase === 'between';
    }
  }

  // ---------- event wiring ----------
  el.scoreToggle.addEventListener('click', function () { state.showScore = !state.showScore; render(); });
  el.settingsToggle.addEventListener('click', function () { state.showSettings = !state.showSettings; render(); });
  el.submitWordBtn.addEventListener('click', submitMyWord);
  el.secretWordInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') submitMyWord(); });
  el.markGuessedBtn.addEventListener('click', markGuessedByMe);
  el.startGameBtn.addEventListener('click', function () {
    if (!isHost()) return;
    if (!state.gotMe || currentIds().length < 2) {
      setText(el.startHint, 'The app needs your Free4Talk identity and at least one other person who has opened this External App.');
      return;
    }
    hostStart();
  });
  el.nextTurnBtn.addEventListener('click', hostNextTurn);
  el.skipTurnBtn.addEventListener('click', function () { hostSkipTurn('host skipped'); });
  el.turnOrderSelect.addEventListener('change', function () {
    if (!isHost()) return;
    state.settings.turnOrder = el.turnOrderSelect.value;
    broadcastState();
  });
  el.allowSelfRate.addEventListener('change', function () {
    if (!isHost()) return;
    state.settings.allowSelfRate = el.allowSelfRate.checked;
    broadcastState();
  });
  el.resetScoresBtn.addEventListener('click', function () {
    if (!isHost()) return;
    if (!state.resetArmed) {
      state.resetArmed = true;
      render();
      setTimeout(function () { state.resetArmed = false; render(); }, 4000);
      return;
    }
    state.resetArmed = false;
    hostResetScores();
  });

  render();
  window.__appBooted = true;
})();
