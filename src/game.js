'use strict';
// NER-team játéklogika – szerveroldali, tiszta (az időt kívülről kapja, a véletlent injektálhatjuk).

const { EventEmitter } = require('events');
const crypto = require('crypto');
const { isMomentary, TYPE_TIME_BONUS } = require('./content');

const MAX_PLAYERS = 10;
const MIN_PLAYERS = 2;
const NAME_MAX = 16;
const LOBBY_GRACE_MS = 45000; // ennyi ideig tartjuk a lecsatlakozott játékost a lobbiban

const DEFAULT_OPTIONS = {
  maxPlayers: MAX_PLAYERS,
  // Szint célja: (base + perPlayer * n) * (1 + levelGrowth * (szint-1)), * targetScale
  targetBase: 12,
  targetPerPlayer: 7,
  levelGrowth: 0.1,
  targetScale: 1,
  fixedTarget: 0, // >0 esetén minden szint célja ennyi (teszteléshez)
  // Parancsidő: max(cmdMin, cmdStart - cmdStep*(szint-1)) másodperc * cmdTimeScale
  cmdStart: 12,
  cmdMin: 7,
  cmdStep: 1,
  cmdTimeScale: 1,
  startHealth: 100,
  timeoutDamage: 8,
  eventDamage: 5, // ennyit sebez minden telefon, amelyik nem hárítja el időben a katasztrófát
  eventDamageTeamCap: 25, // nagy csapatnál telefononként kevesebb, hogy egy katasztrófa összesen kb. ennyit vigyen
  eventBreather: 8000, // két katasztrófa között legalább ennyi szünet (ms)
  levelHeal: 10,
  eventRate: 1, // 0 = nincs véletlen esemény
  firstEventDelay: 15000,
  otherPanelBias: 0.75,
  panelSizes: [4, 5, 6], // 1., 2., 3+. szint
};

// Minden katasztrófa egy érintéses minijáték a telefonon (táblák lesöprése, mérföldkövek
// sorrendben, törlés, pecsételés). Egyszerre indul minden telefonon; aki nem oldja meg időben, sebez.
const EVENT_DEFS = {
  osszefogas: { clearable: true, minDur: 11000, maxDur: 15000 },
  eu_eljaras: { clearable: true, minDur: 12000, maxDur: 16000 },
  tisza: { clearable: true, minDur: 11000, maxDur: 15000 },
  pride: { clearable: true, minDur: 13000, maxDur: 16000 },
};

function cleanName(name) {
  const s = String(name == null ? '' : name).replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('');
}

class Game extends EventEmitter {
  constructor({ content, rng = Math.random, options = {} } = {}) {
    super();
    if (!content || !Array.isArray(content.controls)) throw new Error('content.controls kell');
    this.content = content;
    this.rng = rng;
    this.opts = { ...DEFAULT_OPTIONS, ...options };
    this.controlsById = new Map(content.controls.map((c) => [c.id, c]));
    this.players = new Map(); // id -> player
    this.order = []; // csatlakozási sorrend
    this.nextId = 1;
    this.resetGame();
  }

  // ---------- segédek ----------
  rand(n) { return Math.floor(this.rng() * n); }
  pick(arr) { return arr[this.rand(arr.length)]; }
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = this.rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  changed() { this.emit('change'); }
  fx(playerId, kind, extra) { this.emit('fx', { playerId, kind, ...extra }); }

  resetGame() {
    this.state = 'lobby';
    this.level = 0;
    this.progress = 0;
    this.target = 0;
    this.health = this.opts.startHealth;
    this.controlState = new Map();
    this.lastValue = new Map(); // pillanatnyi vezérlők utoljára kért értéke
    this.owner = new Map(); // controlId -> playerId
    this.nextEventAt = Infinity;
    this.teamEvent = null; // a mindenkit érintő, éppen futó katasztrófa
    this.lastEventType = null;
    this.pausedAt = null; // katasztrófa alatt áll a parancsok órája
    this.feed = [];
    this.message = '';
    this.solo = false;
    this.startedAt = 0;
    this.endedAt = 0;
    this.stats = { completed: 0, failed: 0, disasters: 0, eventsStarted: 0, eventsCleared: 0, eventsFailed: 0, wrong: 0 };
    for (const p of this.players.values()) this.resetPlayer(p);
  }

  resetPlayer(p) {
    p.panel = [];
    p.command = null;
    p.event = null;
    p.ready = false;
    p.stats = { completed: 0, ownCompleted: 0, failed: 0, cleared: 0, actions: 0 };
  }

  get connectedPlayers() { return this.order.map((id) => this.players.get(id)).filter((p) => p && p.connected); }
  get playerList() { return this.order.map((id) => this.players.get(id)).filter(Boolean); }

  log(text, now) {
    this.feed.unshift({ text, t: now || Date.now() });
    if (this.feed.length > 8) this.feed.length = 8;
  }

  // ---------- játékosok ----------
  join(name, token, now = Date.now()) {
    if (token) {
      const existing = this.playerList.find((p) => p.token === token);
      if (existing) {
        this.setConnected(existing.id, true, now);
        const n = cleanName(name);
        if (n && this.state === 'lobby') existing.name = n;
        this.changed();
        return { ok: true, player: existing, reconnected: true };
      }
    }
    const n = cleanName(name);
    if (!n) return { ok: false, error: 'Adj meg egy nevet!', code: 'name' };
    if (this.state !== 'lobby') return { ok: false, error: 'A játék már folyik. Várd meg, amíg véget ér, és csatlakozz az új játékhoz!', code: 'running' };
    if (this.playerList.length >= this.opts.maxPlayers) return { ok: false, error: `Megtelt a csapat! Legfeljebb ${this.opts.maxPlayers} játékos lehet.`, code: 'full' };
    let finalName = n;
    const taken = (x) => this.playerList.some((p) => p.name.toLocaleLowerCase('hu') === x.toLocaleLowerCase('hu'));
    for (let i = 2; taken(finalName); i++) finalName = Array.from(n).slice(0, NAME_MAX - 2).join('') + ' ' + i;
    const p = {
      id: 'p' + this.nextId++,
      token: crypto.randomBytes(12).toString('hex'),
      name: finalName,
      connected: true,
      disconnectedAt: 0,
      joinedAt: now,
    };
    this.resetPlayer(p);
    this.players.set(p.id, p);
    this.order.push(p.id);
    this.changed();
    return { ok: true, player: p, reconnected: false };
  }

  leave(playerId, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p) return;
    if (this.state === 'lobby' || this.state === 'gameover') {
      this.players.delete(playerId);
      this.order = this.order.filter((id) => id !== playerId);
      this.changed();
    } else {
      this.setConnected(playerId, false, now);
    }
  }

  setConnected(playerId, connected, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    p.disconnectedAt = connected ? 0 : now;
    if (!connected && this.state === 'playing') {
      // A lecsatlakozott játékos parancsa szünetel; a rá irányuló parancsokat büntetés nélkül cseréljük.
      p.command = null;
      if (p.event) p.event = null;
      this.syncPause(now);
      for (const q of this.connectedPlayers) {
        if (q.command && this.owner.get(q.command.controlId) === p.id) this.issueCommand(q, now);
      }
    }
    if (connected && this.state === 'playing' && !p.panel.length) this.assignLatePanel(p);
    if (connected && this.state === 'playing' && !p.command) this.issueCommand(p, now);
    if (this.state === 'interlevel') this.checkAllReady(now);
    this.changed();
  }

  // ---------- játék indítása / szintek ----------
  canStart(solo) {
    const n = this.connectedPlayers.length;
    const min = solo ? 1 : MIN_PLAYERS;
    if (this.state !== 'lobby') return { ok: false, error: 'A játék már elindult.' };
    if (n < min) return { ok: false, error: solo ? 'Legalább 1 játékos kell.' : `Legalább ${MIN_PLAYERS} játékos kell az indításhoz.` };
    if (this.content.controls.length < n) return { ok: false, error: 'Túl kevés vezérlő van a tartalomfájlban ennyi játékoshoz.' };
    return { ok: true };
  }

  start(now = Date.now(), { solo = false } = {}) {
    const c = this.canStart(solo);
    if (!c.ok) return c;
    // A lobbiban lecsatlakozott játékosokat kivesszük
    for (const p of this.playerList) if (!p.connected) { this.players.delete(p.id); }
    this.order = this.order.filter((id) => this.players.has(id));
    this.solo = solo;
    this.startedAt = now;
    this.level = 0;
    this.health = this.opts.startHealth;
    this.feed = [];
    this.startLevel(1, now);
    return { ok: true };
  }

  panelSizeFor(level, nPlayers) {
    const sizes = this.opts.panelSizes;
    const desired = sizes[Math.min(level - 1, sizes.length - 1)];
    const possible = Math.floor(this.content.controls.length / Math.max(1, nPlayers));
    return Math.max(1, Math.min(desired, possible));
  }

  targetFor(level, n) {
    if (this.opts.fixedTarget > 0) return this.opts.fixedTarget;
    const o = this.opts;
    return Math.max(3, Math.round((o.targetBase + o.targetPerPlayer * n) * (1 + o.levelGrowth * (level - 1)) * o.targetScale));
  }

  /** Parancsidő ms-ban; a hosszabb mozdulatok (tartás, tekerés, aláírás…) több időt kapnak. */
  cmdDuration(level, type) {
    const o = this.opts;
    const bonus = (type && TYPE_TIME_BONUS[type]) || 0;
    return Math.round((Math.max(o.cmdMin, o.cmdStart - o.cmdStep * (level - 1)) * 1000 + bonus) * o.cmdTimeScale);
  }

  /** Kezdőállapot: kapcsoló → véletlen bool, tekerő/csúszka → véletlen index, pillanatnyi típus → null. */
  initialState(c) {
    if (c.type === 'toggle') return this.rng() < 0.5;
    if (c.type === 'dial' || c.type === 'slider') return this.rand(c.values.length);
    return null;
  }

  startLevel(level, now) {
    this.level = level;
    this.state = 'playing';
    this.progress = 0;
    const players = this.connectedPlayers;
    this.target = this.targetFor(level, players.length);
    this.dealPanels(players);
    this.levelStartedAt = now;
    this.teamEvent = null; this.pausedAt = null;
    this.nextEventAt = this.opts.eventRate > 0 ? now + this.opts.firstEventDelay / this.opts.eventRate : Infinity;
    for (const p of players) { p.ready = false; p.event = null; p.command = null; }
    for (const p of this.shuffle(players)) this.issueCommand(p, now);
    this.log(`${level}. szint indul!`, now);
    this.changed();
  }

  dealPanels(players) {
    const size = this.panelSizeFor(this.level, players.length);
    const pool = this.shuffle(this.content.controls);
    this.owner = new Map();
    this.controlState = new Map();
    for (const p of this.playerList) p.panel = [];
    let i = 0;
    for (const p of players) {
      p.panel = pool.slice(i, i + size).map((c) => c.id);
      i += size;
      for (const id of p.panel) {
        this.owner.set(id, p.id);
        this.controlState.set(id, this.initialState(this.controlsById.get(id)));
      }
    }
  }

  /** Szint közben visszatérő játékos, akinek nincs pultja: szabad vezérlőket kap. */
  assignLatePanel(p) {
    const size = this.panelSizeFor(this.level, this.connectedPlayers.length);
    const free = this.shuffle(this.content.controls.filter((c) => !this.owner.has(c.id)));
    p.panel = free.slice(0, size).map((c) => c.id);
    for (const id of p.panel) {
      this.owner.set(id, p.id);
      this.controlState.set(id, this.initialState(this.controlsById.get(id)));
    }
  }

  /** Új parancs a játékosnak. Soha nem kéri azt az állapotot, amiben a vezérlő már van. */
  issueCommand(p, now) {
    p.command = null;
    if (this.state !== 'playing' || !p.connected) return null;
    const busy = new Set();
    for (const q of this.players.values()) if (q.command) busy.add(q.command.controlId);
    const candidates = [];
    for (const q of this.connectedPlayers) {
      for (const id of q.panel) if (!busy.has(id)) candidates.push({ id, own: q.id === p.id });
    }
    if (!candidates.length) return null;
    const others = candidates.filter((c) => !c.own);
    const own = candidates.filter((c) => c.own);
    let pool = candidates;
    if (others.length && own.length) pool = this.rng() < this.opts.otherPanelBias ? others : own;
    // ne ugyanazt kérje, mint legutóbb, ha van más
    if (p.lastControlId && pool.length > 1) pool = pool.filter((c) => c.id !== p.lastControlId);
    const choice = this.pick(pool);
    const c = this.controlsById.get(choice.id);
    let value = null;
    if (c.type === 'toggle') value = !this.controlState.get(c.id);
    else if (c.values) {
      // állapotos típusnál ne a mostani állást kérje; pillanatnyinál ne ugyanazt, mint legutóbb ezen a vezérlőn
      const avoid = isMomentary(c) ? this.lastValue.get(c.id) : this.controlState.get(c.id);
      const opts = c.values.map((_, i) => i).filter((i) => i !== avoid);
      value = this.pick(opts.length ? opts : c.values.map((_, i) => i));
    }
    return this.setCommand(p, c, value, now);
  }

  /** Parancs szövege egy vezérlőre és célértékre. */
  commandText(c, value) {
    if (c.type === 'toggle') return value ? c.on : c.off;
    if (c.values && value != null) return c.command.split('{value}').join(c.values[value]);
    return c.command;
  }

  setCommand(p, c, value, now) {
    const dur = this.cmdDuration(this.level, c.type);
    p.command = { id: crypto.randomBytes(4).toString('hex'), controlId: c.id, value, text: this.commandText(c, value), issuedAt: now, expiresAt: now + dur, duration: dur };
    p.lastControlId = c.id;
    if (c.values) this.lastValue.set(c.id, value);
    return p.command;
  }

  /**
   * A kliens által küldött érték ellenőrzése és normalizálása.
   * Visszaad: { ok, v } – v a parancsokkal összevethető érték (index / bool / null), -1 = érvényes, de egyik opcióval sem egyezik.
   */
  parseValue(c, value) {
    const bad = { ok: false };
    switch (c.type) {
      case 'toggle': return typeof value === 'boolean' ? { ok: true, v: value } : bad;
      case 'dial': case 'slider': case 'choice': case 'drag': case 'swipe': {
        if (c.type === 'swipe' && !c.values) return value == null || value === 0 ? { ok: true, v: null } : bad;
        const v = Number(value);
        if (value === null || value === '' || typeof value === 'boolean' || !Number.isInteger(v) || v < 0 || v >= c.values.length) return bad;
        return { ok: true, v };
      }
      case 'tapcount': case 'crank': {
        const n = Number(value);
        if (value === null || typeof value === 'boolean' || !Number.isInteger(n) || n < 1 || n > 50) return bad;
        return { ok: true, v: c.values.indexOf(String(n)) };
      }
      case 'keypad': {
        if (typeof value !== 'string' || !/^[0-9]{1,8}$/.test(value)) return bad;
        return { ok: true, v: c.values.findIndex((x) => x.replace(/[^0-9]/g, '') === value) };
      }
      default: return { ok: true, v: null }; // button, hold, sign
    }
  }

  // ---------- teszt-segédek (NER_DEBUG) ----------
  /** Adott vezérlők a játékos pultjára (cserével, hogy a pultméretek maradjanak). */
  forcePanel(playerId, ids, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p || this.state !== 'playing' || !Array.isArray(ids)) return false;
    ids = ids.filter((id) => this.controlsById.has(id)).slice(0, Math.max(1, p.panel.length || ids.length));
    const touched = new Set();
    ids.forEach((id, k) => {
      if (p.panel[k] === id) return;
      const cur = p.panel.indexOf(id);
      if (cur >= 0) { [p.panel[cur], p.panel[k]] = [p.panel[k], p.panel[cur]]; return; }
      const prevOwner = this.owner.get(id);
      const old = p.panel[k];
      if (prevOwner) {
        const q = this.players.get(prevOwner);
        const j = q.panel.indexOf(id);
        if (old) { q.panel[j] = old; this.owner.set(old, q.id); this.controlState.set(old, this.initialState(this.controlsById.get(old))); } else q.panel.splice(j, 1);
      } else if (old) { this.owner.delete(old); this.controlState.delete(old); }
      if (old) touched.add(old);
      p.panel[k] = id;
      this.owner.set(id, p.id);
      this.controlState.set(id, this.initialState(this.controlsById.get(id)));
      touched.add(id);
    });
    for (const q of this.connectedPlayers) if (q.command && (touched.has(q.command.controlId) || !this.owner.has(q.command.controlId))) this.issueCommand(q, now);
    this.changed();
    return true;
  }

  /** Egy adott parancs kiosztása (value: index / bool / null). */
  forceCommand(playerId, controlId, value, now = Date.now()) {
    const p = this.players.get(playerId);
    const c = this.controlsById.get(controlId);
    if (!p || !c || this.state !== 'playing' || !this.owner.has(controlId)) return null;
    if (c.type === 'toggle') value = typeof value === 'boolean' ? value : !this.controlState.get(controlId);
    else if (c.values) { value = Number.isInteger(value) && value >= 0 && value < c.values.length ? value : 0; if (!isMomentary(c) && value === this.controlState.get(controlId)) value = (value + 1) % c.values.length; }
    else value = null;
    for (const q of this.connectedPlayers) if (q !== p && q.command && q.command.controlId === controlId) q.command = null;
    const cmd = this.setCommand(p, c, value, now);
    for (const q of this.connectedPlayers) if (!q.command) this.issueCommand(q, now);
    this.changed();
    return cmd;
  }

  // ---------- akciók ----------
  /** Egy játékos a saját paneljén működtet egy vezérlőt. */
  action(playerId, controlId, value, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p || this.state !== 'playing') return { ok: false, error: 'not-playing' };
    if (!p.panel.includes(controlId)) return { ok: false, error: 'not-your-control' };
    const c = this.controlsById.get(controlId);
    const parsed = this.parseValue(c, value);
    if (!parsed.ok) return { ok: false, error: 'bad-value' };
    const v = parsed.v;
    const momentary = isMomentary(c);
    if (!momentary) this.controlState.set(controlId, v);
    p.stats.actions++;
    // Van-e parancs, ami erre vonatkozik? (pillanatnyi típusnál -1 = egyik opció sem)
    let matched = null;
    if (v !== -1) {
      for (const q of this.connectedPlayers) {
        const cmd = q.command;
        if (cmd && cmd.controlId === controlId && cmd.value === v) { matched = q; break; }
      }
    }
    if (matched) {
      this.stats.completed++;
      p.stats.completed++;
      if (matched.id === p.id) p.stats.ownCompleted++;
      this.progress++;
      this.fx(matched.id, 'success');
      if (matched.id !== p.id) this.fx(p.id, 'good');
      this.issueCommand(matched, now);
      if (this.progress >= this.target) this.levelComplete(now);
    } else {
      this.stats.wrong++;
      // pillanatnyi mozdulatnál jelezzük, hogy ez most nem kellett ("rossz!")
      this.fx(p.id, momentary ? 'miss' : 'neutral', momentary ? { controlId } : undefined);
    }
    this.changed();
    return { ok: true, matched: !!matched };
  }

  levelComplete(now) {
    this.state = 'interlevel';
    this.health = Math.min(this.opts.startHealth, this.health + this.opts.levelHeal);
    this.message = this.pick(this.content.texts.levelUp);
    for (const p of this.players.values()) { p.ready = false; p.command = null; p.event = null; }
    this.teamEvent = null; this.pausedAt = null;
    this.nextEventAt = Infinity;
    this.log(`${this.level}. szint teljesítve!`, now);
    for (const p of this.connectedPlayers) this.fx(p.id, 'levelup');
  }

  ready(playerId, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p || this.state !== 'interlevel') return;
    p.ready = true;
    this.checkAllReady(now);
    this.changed();
  }

  checkAllReady(now) {
    const ps = this.connectedPlayers;
    if (this.state === 'interlevel' && ps.length && ps.every((p) => p.ready)) this.startLevel(this.level + 1, now);
  }

  forceContinue(now = Date.now()) {
    if (this.state !== 'interlevel' || !this.connectedPlayers.length) return;
    this.startLevel(this.level + 1, now);
  }

  newGame() {
    // Lecsatlakozott játékosok kikerülnek, a többiek maradnak a lobbiban
    for (const p of this.playerList) if (!p.connected) this.players.delete(p.id);
    this.order = this.order.filter((id) => this.players.has(id));
    this.resetGame();
    this.changed();
  }

  damage(amount, now) {
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0 && this.state === 'playing') this.gameOver(now);
  }

  gameOver(now) {
    this.state = 'gameover';
    this.endedAt = now;
    this.message = this.pick(this.content.texts.gameOver);
    for (const p of this.players.values()) { p.command = null; p.event = null; }
    this.teamEvent = null; this.pausedAt = null;
    this.nextEventAt = Infinity;
    this.log('Vége a játéknak!', now);
    for (const p of this.connectedPlayers) this.fx(p.id, 'gameover');
  }

  // ---------- események (katasztrófák) ----------
  availableEventTypes() {
    const ev = this.content.events || {};
    return Object.keys(EVENT_DEFS).filter((t) => ev[t]);
  }

  eventDuration(type) {
    const def = EVENT_DEFS[type];
    return def.minDur + this.rand(def.maxDur - def.minDur + 1);
  }

  /** Egy telefon katasztrófája. A játékban a startTeamEvent hívja minden telefonra; magában csak teszthez. */
  startEvent(playerId, type, now = Date.now(), duration) {
    const p = this.players.get(playerId);
    const def = EVENT_DEFS[type];
    if (!p || !def || this.state !== 'playing' || !p.connected || p.event) return null;
    const dur = duration || this.eventDuration(type);
    const info = (this.content.events && this.content.events[type]) || {};
    const list = info.slogans || info.captions || [];
    p.event = {
      id: crypto.randomBytes(4).toString('hex'), type, startedAt: now, endsAt: now + dur, duration: dur,
      clearable: def.clearable, title: info.title || type, subtitle: info.subtitle || '',
      cleared: info.cleared || '', texts: this.shuffle(list).slice(0, 8),
    };
    this.stats.eventsStarted++;
    this.fx(p.id, 'event', { type });
    this.syncPause(now);
    this.changed();
    return p.event;
  }

  /** Ugyanaz a katasztrófa egyszerre, ugyanannyi időre minden csatlakozott telefonon. */
  startTeamEvent(type, now = Date.now(), duration) {
    if (!EVENT_DEFS[type] || this.state !== 'playing' || this.teamEvent) return null;
    const players = this.connectedPlayers;
    if (!players.length || players.some((p) => p.event)) return null;
    const dur = duration || this.eventDuration(type);
    const info = (this.content.events && this.content.events[type]) || {};
    this.teamEvent = { type, title: info.title || type, startedAt: now, endsAt: now + dur, duration: dur, playerIds: players.map((p) => p.id), cleared: [], failed: [] };
    this.lastEventType = type;
    this.stats.disasters++;
    for (const p of players) this.startEvent(p.id, type, now, dur);
    this.log(`${this.teamEvent.title.replace(/[!.]+$/, '')} – mindenkinél!`, now);
    return this.teamEvent;
  }

  /** Sebzés telefononként: nagy csapatnál kisebb, különben egyetlen katasztrófa elvinné a fél életerőt. */
  eventDamageFor(nPlayers) {
    const o = this.opts;
    return Math.min(o.eventDamage, Math.max(2, Math.round(o.eventDamageTeamCap / Math.max(1, nPlayers))));
  }

  maybeSpawnEvents(now) {
    if (now < this.nextEventAt) return;
    if (!(this.opts.eventRate > 0)) { this.nextEventAt = Infinity; return; }
    if (this.connectedPlayers.some((p) => p.event)) return; // előbb a mostani érjen véget
    const all = this.availableEventTypes();
    const types = all.length > 1 ? all.filter((t) => t !== this.lastEventType) : all;
    const gapBase = Math.max(10, 32 - 4 * (this.level - 1)) * 1000;
    this.nextEventAt = now + (gapBase * (0.7 + 0.6 * this.rng())) / this.opts.eventRate;
    if (types.length) this.startTeamEvent(this.pick(types), now);
  }

  /**
   * Amíg bármelyik telefonon katasztrófa van, minden parancs órája áll (a parancs vezérlője
   * a letakart pulton is lehet). A végén a lejáratok a szünet hosszával kitolódnak.
   */
  syncPause(now) {
    const active = this.state === 'playing' && this.connectedPlayers.some((p) => p.event);
    if (active) { if (this.pausedAt === null) this.pausedAt = now; return; }
    if (this.pausedAt !== null) {
      for (const p of this.players.values()) {
        const c = p.command;
        if (!c) continue;
        const shift = now - Math.max(this.pausedAt, c.issuedAt);
        c.issuedAt += shift; c.expiresAt += shift;
      }
      this.pausedAt = null;
      this.nextEventAt = Math.max(this.nextEventAt, now + this.opts.eventBreather / (this.opts.eventRate || 1));
    }
    const te = this.teamEvent;
    if (te) {
      const title = te.title.replace(/[!.]+$/, '');
      const names = te.failed.map((id) => (this.players.get(id) || {}).name).filter(Boolean);
      this.log(names.length ? `${title}: ${te.cleared.length}/${te.playerIds.length} elhárítva – lemaradt: ${names.join(', ')}` : `${title}: mindenki elhárította!`, now);
      this.teamEvent = null;
    }
  }

  clearEvent(playerId, eventId, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p || !p.event || !p.event.clearable) return false;
    if (eventId && p.event.id !== eventId) return false;
    const title = (p.event.title || p.event.type).replace(/[!.]+$/, '');
    p.event = null;
    p.stats.cleared++;
    if (!this.teamEvent) this.log(`${p.name} elhárította: ${title}`, now);
    this.stats.eventsCleared++;
    this.fx(p.id, 'cleared');
    if (this.teamEvent) this.teamEvent.cleared.push(p.id);
    this.syncPause(now);
    this.changed();
    return true;
  }

  // ---------- idő ----------
  tick(now = Date.now()) {
    let dirty = false;
    // lobbiban régen lecsatlakozott játékosok törlése
    if (this.state === 'lobby' || this.state === 'gameover') {
      for (const p of this.playerList) {
        if (!p.connected && now - p.disconnectedAt > LOBBY_GRACE_MS) {
          this.players.delete(p.id); this.order = this.order.filter((id) => id !== p.id); dirty = true;
        }
      }
    }
    if (this.state === 'playing') {
      for (const p of this.connectedPlayers) {
        if (!p.event || now < p.event.endsAt) continue;
        p.event = null; dirty = true;
        this.stats.eventsFailed++;
        if (this.teamEvent) this.teamEvent.failed.push(p.id);
        this.fx(p.id, 'fail');
        this.damage(this.eventDamageFor(this.teamEvent ? this.teamEvent.playerIds.length : 1), now);
        if (this.state !== 'playing') break;
      }
      if (dirty) this.syncPause(now);
      for (const p of this.connectedPlayers) {
        if (this.state !== 'playing') break;
        if (p.command && this.pausedAt === null && now >= p.command.expiresAt) {
          this.stats.failed++;
          p.stats.failed++;
          this.fx(p.id, 'fail');
          this.damage(this.opts.timeoutDamage, now);
          if (this.state === 'playing') this.issueCommand(p, now);
          dirty = true;
        } else if (!p.command) {
          if (this.issueCommand(p, now)) dirty = true;
        }
      }
      if (this.state === 'playing') {
        const before = this.stats.eventsStarted;
        this.maybeSpawnEvents(now);
        if (this.stats.eventsStarted !== before) dirty = true;
      }
    }
    if (dirty) this.changed();
  }

  // ---------- nézetek ----------
  controlView(id) {
    const c = this.controlsById.get(id);
    const v = { id: c.id, type: c.type, label: c.label, state: this.controlState.get(id) };
    if (c.values) v.values = c.values;
    if (c.type === 'toggle') { v.onLabel = c.onLabel; v.offLabel = c.offLabel; }
    for (const k of ['layout', 'icon', 'icons', 'dirs', 'ms', 'hint', 'codeLength', 'digits']) if (c[k] !== undefined) v[k] = c[k];
    return v;
  }

  publicPlayers() {
    return this.playerList.map((p) => ({
      id: p.id, name: p.name, connected: p.connected, ready: p.ready,
      event: p.event ? p.event.type : null, stats: p.stats,
      eventResult: this.teamEvent ? (this.teamEvent.cleared.includes(p.id) ? 'cleared' : this.teamEvent.failed.includes(p.id) ? 'failed' : null) : null,
      hasCommand: !!p.command,
    }));
  }

  common(now) {
    return {
      state: this.state, level: this.level, progress: this.progress, target: this.target,
      health: this.health, maxHealth: this.opts.startHealth, message: this.message,
      now, solo: this.solo, players: this.publicPlayers(), stats: this.stats,
      duration: this.endedAt && this.startedAt ? this.endedAt - this.startedAt : 0,
      texts: this.content.texts,
      pausedAt: this.pausedAt,
      teamEvent: this.teamEvent ? { type: this.teamEvent.type, title: this.teamEvent.title, endsAt: this.teamEvent.endsAt, duration: this.teamEvent.duration, total: this.teamEvent.playerIds.length, cleared: this.teamEvent.cleared.length, failed: this.teamEvent.failed.length } : null,
    };
  }

  viewFor(playerId, now = Date.now()) {
    const p = this.players.get(playerId);
    if (!p) return null;
    const v = this.common(now);
    v.me = { id: p.id, name: p.name, ready: p.ready, stats: p.stats };
    v.panel = this.state === 'playing' ? p.panel.map((id) => this.controlView(id)) : [];
    v.command = p.command ? { id: p.command.id, text: p.command.text, issuedAt: p.command.issuedAt, expiresAt: p.command.expiresAt, duration: p.command.duration } : null;
    v.event = p.event ? { ...p.event } : null;
    return v;
  }

  hostView(now = Date.now()) {
    const v = this.common(now);
    v.feed = this.feed;
    v.maxPlayers = this.opts.maxPlayers;
    v.minPlayers = MIN_PLAYERS;
    return v;
  }
}

module.exports = { Game, MAX_PLAYERS, MIN_PLAYERS, EVENT_DEFS, DEFAULT_OPTIONS, cleanName, LOBBY_GRACE_MS };
