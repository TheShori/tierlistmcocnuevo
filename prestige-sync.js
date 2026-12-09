/* Public prestige data from https://mcoc.gg/json/champions.json.
 * Ascension rounding matches mcoc.gg/js/_init.js (verified 2026-12-09).
 * Reads only: this module never writes to Firebase or changes champion placement.
 */
(function (root) {
  'use strict';
  const INTERVAL = 5 * 60 * 1000;
  const CACHE_KEY = 'theshori.mcoc-prestige.v2';
  const LEGACY_CACHE_KEY = 'theshori.mcoc-prestige.v1';
  const keys = [6, 5, 4].flatMap(rank => [4, 3, 2, 1, 0].map(level =>
    `r${rank}_${level ? 'a' + level : 'base'}`));
  const label = key => {
    const [rank, ascension] = key.split('_');
    return `7★ R${rank.slice(1)}${ascension === 'base' ? '' : ' Asc ' + ascension.slice(1)}`;
  };
  const normalize = value => String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

  function validate(payload) {
    if (!payload || !Array.isArray(payload.data) || payload.data.length < 200) {
      throw new Error('Incomplete mcoc.gg champion data');
    }
    // pi now means rank 6; pi_75 explicitly identifies the new format.
    const modern = payload.data.some(c => c && Object.hasOwn(c, 'pi_75'));
    const ids = new Set();
    let sevenStars = 0;
    const data = payload.data.map(c => {
      if (!c || !Number.isInteger(c.id) || ids.has(c.id) || typeof c.name !== 'string' || !c.name.trim()
          || !Array.isArray(c.rarity) || !c.rarity.length
          || c.rarity.some(r => !Number.isInteger(r) || r < 1 || r > 7)
          || (c.ascend !== undefined && typeof c.ascend !== 'boolean')) {
        throw new Error('Invalid mcoc.gg champion record');
      }
      ids.add(c.id);
      const isSeven = c.rarity.includes(7);
      const rankValue = key => {
        if (!isSeven || c[key] == null) return 0; // A missing rank must not block other champions.
        if (!Number.isInteger(c[key]) || c[key] < 0 || c[key] > 1000000) {
          throw new Error('Invalid seven-star prestige');
        }
        return c[key];
      };
      const pi = modern ? rankValue('pi') : 0;
      const pi_75 = rankValue(modern ? 'pi_75' : 'pi');
      const pi_74 = rankValue('pi_74');
      if (isSeven && (pi || pi_75 || pi_74)) sevenStars++;
      const ascend_max = c.ascend_max == null ? (modern ? 4 : 2) : Number(c.ascend_max);
      if (!Number.isInteger(ascend_max) || ascend_max < 1 || ascend_max > 6) {
        throw new Error('Invalid ascension limit');
      }
      return {id: c.id, name: c.name, rarity: c.rarity, ascend: c.ascend === true,
        ascend_max, pi, pi_75, pi_74};
    });
    if (sevenStars < 150) throw new Error('Incomplete seven-star data');
    return data;
  }

  function prestige(c) {
    const result = {};
    for (const rank of [6, 5, 4]) {
      let value = c.rarity.includes(7) ? c[rank === 6 ? 'pi' : 'pi_7' + rank] || 0 : 0;
      result[`r${rank}_base`] = value;
      for (let level = 1; level <= 4; level++) {
        value = value && c.ascend && level <= c.ascend_max
          ? Math.round(value * (level === 1 ? 1.0799 : 1.07995) / 10) * 10 : 0;
        result[`r${rank}_a${level}`] = value;
      }
    }
    return result;
  }

  function createClient(options = {}) {
    let index = new Map();
    let records = [];
    let timer;
    let pending;
    let started = false;
    const state = {updatedAt: null, fresh: false, error: null, incomplete: 0};
    const aliases = options.aliases || {};
    const fetcher = options.fetch || root.fetch.bind(root);
    const changed = () => { if (options.onChange) options.onChange({...state}); };
    const storage = () => options.storage === undefined ? root.localStorage : options.storage;

    function apply(data, updatedAt, fresh) {
      const next = new Map();
      for (const c of data) {
        const value = prestige(c);
        for (const name of [c.name, ...(aliases[c.name.toLowerCase()] || [])]) {
          const key = normalize(name);
          if (next.has(key) && next.get(key).id !== c.id) throw new Error('Ambiguous champion alias');
          next.set(key, {id: c.id, value});
        }
      }
      index = next;
      records = data;
      Object.assign(state, {updatedAt, fresh, error: null,
        incomplete: data.filter(c => c.rarity.includes(7) && (!c.pi_74 || !c.pi_75)).length});
    }

    async function refresh() {
      if (pending) return pending;
      pending = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
          // A rotating URL avoids the source's year-long HTTP cache.
          const bucket = Math.floor(Date.now() / INTERVAL);
          const response = await fetcher('https://mcoc.gg/json/champions.json?theshori=' + bucket,
            {cache: 'no-store', credentials: 'omit', signal: controller.signal});
          if (!response.ok) throw new Error('mcoc.gg HTTP ' + response.status);
          const data = validate(await response.json());
          if (records.length && data.length < records.length * 0.9) throw new Error('Unexpected loss of champions');
          const updatedAt = new Date().toISOString();
          apply(data, updatedAt, true);
          try { storage()?.setItem(CACHE_KEY, JSON.stringify({data, updatedAt})); } catch (_) { /* Storage can be disabled. */ }
        } catch (error) {
          state.fresh = false;
          state.error = error.message;
          if (root.console?.warn) root.console.warn('mcoc.gg prestige update failed:', error.message);
        } finally {
          clearTimeout(timeout);
        }
        changed();
        return {...state};
      })();
      try { return await pending; } finally { pending = null; }
    }

    function resume() {
      if (root.document.visibilityState !== 'hidden'
          && (!state.updatedAt || Date.now() - Date.parse(state.updatedAt) >= INTERVAL)) refresh();
    }

    function start() {
      if (started) return;
      started = true;
      try {
        const cached = JSON.parse(storage()?.getItem(CACHE_KEY) || storage()?.getItem(LEGACY_CACHE_KEY) || 'null');
        if (cached && Number.isFinite(Date.parse(cached.updatedAt))) {
          apply(validate(cached), cached.updatedAt, false);
          changed();
        }
      } catch (_) { /* Ignore damaged or unavailable browser storage. */ }
      refresh();
      timer = setInterval(resume, INTERVAL);
      root.document.addEventListener('visibilitychange', resume);
    }

    function stop() {
      clearInterval(timer);
      root.document.removeEventListener('visibilitychange', resume);
      started = false;
    }

    return {start, stop, refresh, getState: () => ({...state}),
      get: name => {
        const entry = index.get(normalize(name));
        return entry ? {...entry.value} : null;
      }};
  }
  const api = {createClient, validate, prestige, normalize, keys, label};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.McocPrestige = api;
})(typeof window !== 'undefined' ? window : globalThis);

