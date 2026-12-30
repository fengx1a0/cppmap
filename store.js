// Local-first event records. Only this module handles the device credential.
(function (W) {
  'use strict';

  // Capture the edition once, including for delayed writes from a cached tab.
  // Only CP33 had a pre-v4 store and an unqualified sync endpoint.
  const EVENT = W.CPEvent?.id ?? 'CP33';
  const LEGACY = EVENT === 'CP33' ? 'necc.cp33.toy.fav' : null;
  const PREFIX = 'cpmap.' + EVENT.toLowerCase() + '.v4.';
  const SYNC = '/cpmap/api/sync' + (EVENT === 'CP33' ? '' : '/' + EVENT);
  const BATCH = PREFIX + 'batch.';
  const DEVICE = PREFIX + 'device';
  const JOURNAL = PREFIX + 'journal';
  // Keep consent with this browser's journal, independently of the credential.
  // Neither the sentinel for local-only use nor the binding contains a token.
  const OWNER = PREFIX + 'owner';
  const ownerOf = d => d.id + '.' + d.since;
  const BASE = '0'.repeat(28);
  const own = (o, key) => Object.prototype.hasOwnProperty.call(o, key);
  const dict = () => Object.create(null);
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  const stamp = x => typeof x === 'string' && /^[a-f0-9]{28}$/.test(x) && !x.startsWith('ffffffffffff');
  const note = text => Array.from(text.replace(/[\ud800-\udfff]/gu, '\ufffd')).slice(0, 60).join('');

  function random(bytes) {
    const a = W.crypto.getRandomValues(new Uint8Array(bytes));
    return Array.from(a, n => n.toString(16).padStart(2, '0')).join('');
  }

  // Only journal keys need a fallback in older WebViews. Device credentials never do.
  function nonce() {
    try { return random(8); }
    catch (_) { return Array.from({length: 16}, () => Math.floor(Math.random() * 16).toString(16)).join(''); }
  }

  function validCPP(data) {
    return object(data) && typeof data.event === 'string' && typeof data.code === 'string'
      && Array.isArray(data.products) && data.products.length > 0
      && data.products.every(p => object(p) && typeof p.title === 'string');
  }

  // A row belongs to one lifetime of a favorite. A newer one-field row removes it.
  // [created, batch position, done, note, done changed at, note changed at]
  function validRow(row) {
    return Array.isArray(row) && stamp(row[0]) && (row.length === 1 ||
      (row.length === 6 && Number.isInteger(row[1]) && row[1] >= 0 && row[1] <= 0xffffffff
        && typeof row[2] === 'boolean' && typeof row[3] === 'string' && note(row[3]) === row[3]
        && row.slice(4).every(x => x === '' || (stamp(x) && x > row[0]))));
  }

  function parseDevice(raw) {
    try {
      const d = JSON.parse(raw);
      if (object(d) && typeof d.id === 'string' && /^[a-f0-9]{32}$/.test(d.id)
          && typeof d.token === 'string' && /^[a-f0-9]{64}$/.test(d.token)
          && stamp(d.since) && [0, 1].includes(d.enabled)) return d;
    } catch (_) { /* Preserve malformed credentials for recovery. */ }
    return null;
  }

  function create(M, s, {notify = () => {}, onChange = () => {}} = {}) {
    const here = id => typeof id === 'string' && id !== 'me' && own(M.index, id);
    const external = id => typeof id === 'string' && id.startsWith('cpp:') && id.length > 4;
    const loc = W.location || {};
    const secure = (loc.protocol === 'https:' && W.isSecureContext !== false)
      || (loc.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(loc.hostname));
    const supported = secure && W.crypto && W.crypto.getRandomValues && W.fetch && W.AbortController;
    const online = () => !W.navigator || W.navigator.onLine !== false;
    const records = new Map(), dirty = new Set(), chunks = new Set(), warnings = new Set();
    const partial = new Set(), blocked = new Map();
    let storage, local = false, legacyRead = false, changed = false, clock = 0;
    const legacyText = () => LEGACY ? storage.getItem(LEGACY) : null;
    let damaged = false, skipped = 0;
    let device = null, badDevice = false, paused = false, phase = 'off';
    let firstRead = true, backupIssue = '', journal, generation = 0;
    const bindingOf = d => ownerOf(d) + '.' + journal;
    let active, timer, backoff = 2000;

    function warn(message) {
      if (warnings.has(message)) return;
      warnings.add(message);
      notify(message);
    }

    function tick() {
      return (++clock).toString(16).padStart(12, '0') + nonce();
    }

    function put(id, row, data, write) {
      records.set(id, {row, data});
      if (write) dirty.add(id);
      changed = true;
    }

    function merge(id, row, data, write) {
      for (const v of [row[0], row[4], row[5]]) {
        if (v) clock = Math.max(clock, parseInt(v.slice(0, 12), 16));
      }
      const old = records.get(id);
      if (!old || old.row[0] < row[0]) {
        put(id, row, data, write);
      } else if (old.row[0] === row[0] && row.length === 6 && old.row.length === 6) {
        const next = old.row.slice();
        for (const i of [2, 3]) {
          if (row[i + 2] > next[i + 2]) {
            next[i] = row[i];
            next[i + 2] = row[i + 2];
          }
        }
        if (next[4] !== old.row[4] || next[5] !== old.row[5] || (!old.data && data)) {
          put(id, next, old.data || data, write);
        }
      }
    }

    function publish() {
      if (!changed) return false;
      s.fav = [];
      s.done = dict();
      s.notes = dict();
      s.cpp = dict();
      for (const [id, {row, data}] of records) {
        if (row.length === 1) continue;
        s.fav.push(id);
        if (row[2]) s.done[id] = true;
        if (row[3]) s.notes[id] = row[3];
        if (data) s.cpp[id] = data;
      }
      s.fav.sort((a, b) => {
        const x = records.get(a).row, y = records.get(b).row;
        return x[0] === y[0] ? x[1] - y[1] : x[0] > y[0] ? -1 : 1;
      });
      changed = false;
      return true;
    }

    function migrate(text) {
      // Leave the old key untouched, even if only part of it could be decoded.
      const raw = JSON.parse(text);
      const ids = Array.isArray(raw) ? raw : object(raw) && (raw.v == null || raw.v === 3) && raw.ids;
      if (!Array.isArray(ids)) throw Error();
      let invalid = 0;
      ids.forEach((id, i) => {
        if (typeof id !== 'string') { invalid++; return; }
        if (records.has(id)) return;
        const data = raw.cpp && validCPP(raw.cpp[id]) ? raw.cpp[id] : undefined;
        if (!here(id) && !(external(id) && data)) { invalid++; return; }
        const done = !!raw.done && raw.done[id] === true;
        const memo = raw.notes && typeof raw.notes[id] === 'string' ? note(raw.notes[id]) : '';
        put(id, [BASE, i, done, memo, '', ''], data, true);
      });
      return invalid;
    }

    function loadBatch(key, text) {
      const batch = JSON.parse(text);
      if (!object(batch) || !object(batch.rows) || !object(batch.cpp)) throw Error();
      let invalid = 0;
      for (const [id, row] of Object.entries(batch.rows)) {
        const data = batch.cpp[id];
        if (!validRow(row) || (data !== undefined && !validCPP(data))
            || (!here(id) && !(external(id) && (row.length === 1 || data)))) {
          invalid++;
          continue;
        }
        merge(id, row, row.length === 1 ? undefined : data, false);
      }
      if (invalid) partial.add(key);
      else {
        partial.delete(key);
        chunks.add(key);
      }
      return invalid;
    }

    function cancel() {
      clearTimeout(timer);
      if (active) active.abort();
      active = null;
    }

    // Invalidate the request before attempting any fallible storage operation.
    // If persistence fails, a restored credential still cannot resume this tab.
    function suspend(reason) {
      if (device) blocked.set(bindingOf(device), reason);
      cancel();
      device = null;
      phase = 'off';
      backupIssue = reason;
    }

    function bindingFor(owner, next, upgrade, empty) {
      if (owner === 'rejected' || owner === 'changed') return owner;
      if (blocked.has(owner)) return blocked.get(owner);
      if (!next) return !badDevice && !device && (owner === null || owner === 'local') ? 'local' : 'changed';
      // Only an empty, never-initialised store can recover from a standalone
      // v4 credential. A legacy list (even []), a tombstone or a previous
      // local-only session must not inherit another browser's enabled flag.
      if (upgrade && (owner === ownerOf(next) || (owner === null && empty))) return bindingOf(next);
      if (owner !== bindingOf(next)) return 'changed';
      if (device && device.id === next.id && device.token !== next.token) return 'changed';
      return owner;
    }

    function readDevice(upgrade = false, empty = false) {
      const raw = storage.getItem(DEVICE);
      const owner = storage.getItem(OWNER);
      let next = parseDevice(raw);
      badDevice = raw !== null && !next;
      if (badDevice) warn('设备备份凭证无法读取，已保留原值。心愿仍可保存在本机。');
      const binding = bindingFor(owner, next, upgrade, empty);
      firstRead = false;
      if (binding === 'rejected' || binding === 'changed') {
        suspend(binding);
        if (owner) blocked.set(owner, binding);
        next = null;
      } else backupIssue = '';
      if (binding !== owner) storage.setItem(OWNER, binding);
      if (next) clock = Math.max(clock, parseInt(next.since.slice(0, 12), 16));
      // A failed pause is retried before any upload, even when a larger batch
      // cannot fit. The numeric flag keeps the credential item the same size.
      if (paused && next && next.enabled) {
        next.enabled = 0;
        storage.setItem(DEVICE, JSON.stringify(next));
      }
      paused = false;
      if (JSON.stringify(next) !== JSON.stringify(device)) {
        cancel();
        device = next;
        phase = device && device.enabled ? 'pending' : 'off';
      }
    }

    function unavailable() {
      local = s.store = false;
      warn('本机存储不可用，未保存的更改仅在当前页面有效。');
    }

    function reloadJournal(reset) {
      // Compaction retains the journal marker and any unsaved edits. A new
      // journal must not inherit even a failed write from the previous one.
      if (reset) {
        cancel();
        device = null;
        phase = 'off';
        blocked.clear();
        dirty.clear();
        clock = 0;
        generation++;
      }
      for (const id of records.keys()) if (!dirty.has(id)) records.delete(id);
      chunks.clear();
      partial.clear();
      changed = true;
      legacyRead = false;
    }

    function read() {
      try {
        storage = W.localStorage;
        const marker = storage.getItem(JOURNAL);
        const keys = new Set();
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(BATCH)) keys.add(k);
        }
        const reset = journal !== undefined && marker !== journal;
        if (reset || [...chunks, ...partial].some(k => !keys.has(k))) reloadJournal(reset);
        journal = marker;
        // Only intact inputs are cached. Re-read damaged ones on retry, and
        // never include their original keys in journal compaction.
        let failed = false, invalid = 0;
        for (const key of keys) {
          if (chunks.has(key)) continue;
          const text = storage.getItem(key);
          if (text === null) continue;
          try { invalid += loadBatch(key, text); }
          catch (_) { failed = true; }
        }
        if (!legacyRead) {
          const text = legacyText();
          try {
            const missing = text === null ? 0 : migrate(text);
            invalid += missing;
            legacyRead = !missing;
          } catch (_) { failed = true; }
        }
        damaged = failed || invalid > 0;
        skipped = invalid;
        if (damaged) warn('部分心愿无法读取，已保留原数据。');
        if (!journal || !/^[a-f0-9]{16}$/.test(journal)) {
          const id = nonce();
          // Another tab may have initialised the store during the first scan.
          if (storage.getItem(JOURNAL) !== marker) return read();
          storage.setItem(JOURNAL, id);
          journal = id;
        }
        if (supported) {
          const upgrade = firstRead && marker === null;
          readDevice(upgrade, upgrade && !records.size && !damaged && !keys.size && legacyText() === null);
        }
        return true;
      } catch (_) {
        unavailable();
        return false;
      }
    }

    function pack(ids) {
      const rows = dict(), cpp = dict();
      for (const id of ids) {
        const {row, data} = records.get(id);
        rows[id] = row;
        if (data) cpp[id] = data;
      }
      return JSON.stringify({rows, cpp});
    }

    // Each batch has its own immutable key. Compaction removes only keys that
    // contributed to our snapshot, after the replacement has been written.
    function save(readable) {
      if (!readable) return;
      try {
        if (dirty.size) {
          const key = BATCH + nonce();
          let compact = chunks.size >= 24;
          if (compact) {
            try { storage.setItem(key, pack(records.keys())); }
            catch (_) { compact = false; }
          }
          if (!compact) storage.setItem(key, pack(dirty));
          dirty.clear();
          if (compact) {
            for (const k of chunks) storage.removeItem(k);
            chunks.clear();
          }
          chunks.add(key);
        } else if (!local) {
          const key = PREFIX + 'probe.' + nonce();
          storage.setItem(key, '1');
          storage.removeItem(key);
        }
        local = s.store = true;
      } catch (_) { unavailable(); }
    }

    function enabled() {
      return !!(supported && device && device.enabled && !paused);
    }

    function status() {
      const cloud = enabled() ? (local ? phase : 'error')
        : supported && local && !badDevice ? 'off' : 'unavailable';
      return {local, cloud, damaged, skipped, badDevice, backupIssue};
    }

    function queue(delay = 350) {
      clearTimeout(timer);
      if (!enabled() || active) return;
      phase = 'pending';
      if (local && online()) timer = setTimeout(sync, delay);
    }

    // Capture this when the editor opens. A storage event or a cloud reply
    // may update records while the draft still refers to the previous row.
    function version(id) {
      const record = records.get(id);
      if (!record || record.row.length === 1) return null;
      const {row, data} = record;
      return {generation, created: row[0], done: row[4], note: row[5], products: data ? data.products.length : 0};
    }

    function conflict({id, type, expected}) {
      const now = version(id);
      if (!now) return 'removed';
      // Legacy imports all use BASE, including after a site-data reset.
      if (!expected || expected.generation !== generation || expected.created !== now.created) return 'replaced';
      if (type !== 'done' && expected.note !== now.note) return 'note';
      if (type !== 'note' && expected.done !== now.done) return 'done';
      if (type === 'remove' && expected.products !== now.products) return 'products';
      return '';
    }

    // Two tabs can both pass a read-before-write check in the same instant.
    // Keep the synchronous check and journal append together across tabs.
    function edit(update) {
      if (!local) return update();
      const name = PREFIX + 'edit';
      let started = false;
      function run() {
        if (started) return;
        started = true;
        return update();
      }
      // Plain HTTP lacks Web Locks. An exclusive transaction on an empty
      // object store also serializes tabs without storing any wish data.
      function fallback() {
        if (!('indexedDB' in W)) return run();
        try {
          const request = W.indexedDB.open(name, 1);
          request.onupgradeneeded = () => request.result.createObjectStore('edits');
          request.onerror = request.onblocked = run;
          request.onsuccess = () => {
            const db = request.result;
            try {
              const tx = db.transaction('edits', 'readwrite');
              tx.onabort = run;
              tx.objectStore('edits').get(0).onsuccess = run;
            } catch (_) { run(); }
            finally { db.close(); }
          };
        } catch (_) { run(); }
      }
      try {
        if (W.navigator && W.navigator.locks) {
          return W.navigator.locks.request(name, run).catch(error => {
            if (started) throw error;
            fallback();
          });
        }
      } catch (_) { /* The browser may restrict storage APIs independently. */ }
      return fallback();
    }

    function apply(ops, onConflict) {
      if (!Array.isArray(ops)) return 0;
      const before = new Map(ops.filter(object).map(op => [op.id, records.get(op.id)]));
      const readable = read(), v = tick();
      let count = 0;
      ops.forEach((op, i) => {
        if (!object(op)) return;
        const {type, id, value} = op;
        const old = records.get(id), exists = old && old.row.length === 6;
        if (type === 'add') {
          const data = validCPP(op.data) ? op.data : undefined;
          if (exists || (!here(id) && !(external(id) && data))) return;
          const memo = typeof op.note === 'string' ? note(op.note.trim()) : '';
          put(id, [v, i, op.done === true, memo, '', ''], data, true);
        } else {
          if (own(op, 'expected')) {
            const reason = conflict(op);
            if (reason) {
              if (onConflict) onConflict(reason, id);
              return;
            }
          }
          if (!exists) return;
          // A stale editor must not edit a different, re-added favorite.
          const prev = before.get(id);
          if (prev && old.row[0] !== v && prev.row[0] !== old.row[0]) return;
          if (type === 'remove') put(id, [v], undefined, true);
          else {
            const row = old.row.slice();
            if (type === 'done' && typeof value === 'boolean' && value !== row[2]) {
              row[2] = value;
              row[4] = row[0] === v ? '' : v;
            } else if (type === 'note' && typeof value === 'string' && note(value.trim()) !== row[3]) {
              row[3] = note(value.trim());
              row[5] = row[0] === v ? '' : v;
            } else return;
            put(id, row, old.data, true);
          }
        }
        count++;
      });
      save(readable);
      if (publish() || phase === 'pending') queue();
      return count;
    }

    function setCloud(on, renew = false) {
      if (!supported || typeof on !== 'boolean') return false;
      if (!on) {
        paused = true;
        cancel();
      }
      const readable = read();
      save(readable);
      publish();
      if (!readable || (badDevice && !(on && renew))) return false;
      if (!on) return !enabled();
      if (!local) return false;
      try {
        const next = device || {id: random(16), token: random(32), since: tick()};
        if (!device) storage.setItem(OWNER, bindingOf(next));
        storage.setItem(DEVICE, JSON.stringify({...next, enabled: 1}));
        readDevice();
        backoff = 2000;
        queue(0);
        return enabled();
      } catch (_) {
        warn('无法保存设备凭证，未开启备份。');
        return false;
      }
    }

    function cloudRows() {
      const rows = dict();
      for (const [id, {row}] of records) {
        // No CPP details. A deletion from before the first opt-in is private.
        if (here(id) && (row.length === 6 || row[0] > device.since)) rows[id] = row;
      }
      return rows;
    }

    function retry() {
      save(read());
      backoff = 2000;
      queue(0);
      onChange({data: publish()});
    }

    // The durable queue is the merged local state including tombstones.
    // No separate completion flag can lose an edit made during a request.
    async function sync() {
      save(read());
      const data = publish();
      if (!local || !enabled() || active || !online()) {
        onChange({data});
        return;
      }
      const controller = active = new W.AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      phase = 'syncing';
      onChange({data});
      let again = false, serverError = false;
      // A tab may have switched identities before its storage event arrives.
      // Recheck after the last await before merging a successful reply.
      function currentRequest() {
        if (active !== controller) return false;
        if (controller.signal.aborted) throw Error();
        const readable = read();
        if (active === controller) return readable;
        save(readable);
        queue(0);
        onChange({data: publish()});
        return false;
      }
      try {
        const sent = cloudRows();
        const response = await W.fetch(SYNC, {
          method: 'POST', mode: 'same-origin', credentials: 'omit', cache: 'no-store',
          // WebKit sends Origin: null for a POST with no-referrer. Keep the
          // real origin for server checks and strip all page/query details.
          redirect: 'error', referrer: '/', referrerPolicy: 'same-origin', signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + device.id + '.' + device.token
          },
          body: JSON.stringify({v: 1, records: sent})
        });
        serverError = true;
        if (response.status === 401 || response.status === 403) {
          if (active !== controller) return;
          // Remember this request's owner even if storage cannot be read.
          // A different backup may have been authorised while we waited.
          suspend('rejected');
          save(read());
          queue(0);
          onChange({data: publish()});
          return;
        }
        if (!response.ok) throw Error();
        const reply = await response.json();
        if (active !== controller) return;
        if (!object(reply) || reply.v !== 1 || !object(reply.records)
            || !Object.keys(sent).every(id => own(reply.records, id))
            || !Object.entries(reply.records).every(([id, row]) => here(id) && validRow(row))) {
          throw Error();
        }
        if (!currentRequest()) return;
        for (const [id, row] of Object.entries(reply.records)) merge(id, row, undefined, true);
        save(true);
        const current = cloudRows();
        again = Object.keys(current).some(id => JSON.stringify(current[id]) !== JSON.stringify(reply.records[id]));
        phase = again ? 'pending' : 'saved';
        backoff = 2000;
      } catch (_) {
        if (active !== controller) return;
        phase = serverError ? 'error' : 'pending';
        if (online()) {
          timer = setTimeout(sync, backoff);
          backoff = Math.min(backoff * 2, 60000);
        }
      } finally {
        clearTimeout(timeout);
        if (active === controller) {
          active = null;
          if (again) queue();
          onChange({data: publish()});
        }
      }
    }

    W.addEventListener('storage', event => {
      const previous = status();
      if (event.key === DEVICE && device && event.newValue !== undefined) {
        // A removed or substituted credential may already be back on disk.
        // A delayed notification for a previous UID must not stop a new one.
        const old = parseDevice(event.oldValue), next = parseDevice(event.newValue);
        if ((!event.oldValue || (old && ownerOf(old) === ownerOf(device))) &&
            (!next || ownerOf(next) !== ownerOf(device) || next.token !== device.token)) suspend('changed');
      } else if (event.key === LEGACY) legacyRead = false;
      else if (event.key && event.key.startsWith(BATCH)) {
        if (event.newValue !== null) chunks.delete(event.key);
      } else if (![null, JOURNAL, DEVICE, OWNER].includes(event.key)) return;
      save(read());
      const data = publish();
      if (data || event.key === DEVICE || event.key === OWNER) queue();
      if (data || previous.local !== local || previous.cloud !== status().cloud ||
          previous.damaged !== damaged || previous.skipped !== skipped || previous.badDevice !== badDevice ||
          previous.backupIssue !== backupIssue) onChange({data});
    });
    W.addEventListener('online', retry);
    W.addEventListener('pageshow', event => { if (event.persisted) retry(); });
    W.document.addEventListener('visibilitychange', () => {
      if (!W.document.hidden) retry();
    });

    changed = true;
    save(read());
    publish();
    queue(0);
    return {apply, version, edit, status, setCloud, retry};
  }

  W.CPRecords = {create};
})(window);
