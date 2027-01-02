/* York Research Directory — what the graph shows: turns entries and people into nodes and links, and works out
 * every force setting for graph-physics.js. No drawing and no DOM, so scripts/prerender.mjs runs it too, to
 * compute the layouts of the unfiltered graphs ahead of time (assets/data/graph-layout-*.js).
 *
 * GraphModel.build(items, { mode, showPeople, sharedOnly }, opts, prev) → { nodes, links, byId, neighbors, meta }
 *   (the modes are described in graph.js; prev: the last graph's byId, whose nodes keep their places)
 * GraphModel.seed(model) gives new nodes a starting place
 * GraphModel.physics(model, mode) → typed arrays for graph-physics.js
 * GraphModel.layoutKey(model) → { key, order }: identifies a graph by its nodes and links, whatever order they
 *   come in; order lists the nodes as a stored layout does.
 */
(function (scope) {
  'use strict';

  const MAX_TOPICS = 220;

  // Each entry's topics, lower-cased and de-duplicated ([key, label] pairs). Entries don't change,
  // so this is worked out once per entry rather than on every filter click.
  const topicCache = new WeakMap();
  function topicsOf(it) {
    let t = topicCache.get(it);
    if (!t) {
      const seen = new Map();
      for (const x of it.keywords || []) { const k = x.toLowerCase().trim(); if (!seen.has(k)) seen.set(k, x); }
      t = [...seen];
      topicCache.set(it, t);
    }
    return t;
  }
  // Topics (in tnode order) that match any of a person's interests. A topic matches when it is the interest
  // or appears in it as whole words, with or without a final "s" ("machine learning" in "machine learning
  // in health"). Topics under 4 letters only match exactly. Each run of words in the interest is looked up in
  // the topic map, which is far quicker than testing every topic against every interest.
  const WORD = /[a-z0-9]/;
  function topicsIn(interests, tnode, rank) {
    const hits = new Set();
    for (const s of interests) {
      if (tnode.has(s)) hits.add(s);
      const starts = [], ends = [];
      for (let i = 0; i <= s.length; i++) {
        if (i < s.length && (i === 0 || !WORD.test(s[i - 1]))) starts.push(i);
        const edge = (k) => k === s.length || !WORD.test(s[k]);
        if (i && (edge(i) || (s[i] === 's' && edge(i + 1)))) ends.push(i);
      }
      for (const i of starts) for (const j of ends) {
        if (j - i < 4) continue;
        const t = s.slice(i, j);
        if (tnode.has(t)) hits.add(t);
      }
    }
    return [...hits].sort((a, b) => rank.get(a) - rank.get(b));
  }

  function build(items, { mode, showPeople, sharedOnly }, opts, prev = new Map()) {
    const nodes = [], links = [], byId = new Map(), neighbors = new Map();
    let meta;
    const add = (n) => {
      const o = prev.get(n.id);
      if (o) { n.x = o.x; n.y = o.y; }
      byId.set(n.id, n); nodes.push(n); return n;
    };
    const link = (a, b, kind) => {
      links.push({ source: a, target: b, kind });
      (neighbors.get(a.id) || neighbors.set(a.id, new Set()).get(a.id)).add(b);
      (neighbors.get(b.id) || neighbors.set(b.id, new Set()).get(b.id)).add(a);
    };

    if (mode === 'topics') buildTopics();
    else if (mode === 'people') buildPeople();
    else buildStructure();
    return { nodes, links, byId, neighbors, meta };

    function buildTopics() {
      const counts = new Map(), label = new Map();
      for (const it of items) {
        for (const [k, x] of topicsOf(it)) {
          counts.set(k, (counts.get(k) || 0) + 1);
          if (!label.has(k)) label.set(k, x);
        }
      }
      const topics = [...counts].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, MAX_TOPICS);
      const tnode = new Map();
      for (const [k, c] of topics) {
        tnode.set(k, add({ id: 't:' + k, kind: 'topic', label: label.get(k), count: c, r: 4 + Math.sqrt(c) * 2.4 }));
      }
      // With people on, each person joins (a) the topics in their own research interests and (b) the
      // entries in view they lead, so an entry with no shared topic still shows if one of its people does.
      const shown = showPeople ? choosePeople(items, tnode) : new Map();
      let hidden = 0, entries = 0;
      const enode = new Map();
      for (const it of items) {
        const ks = [];
        for (const [k] of topicsOf(it)) if (tnode.has(k)) ks.push(k);
        const ps = (it.people || []).map(([pid]) => pid).filter((pid) => shown.has(pid));
        const iso = !ks.length && !ps.length; // shares no topic and no person: drawn in the outer ring
        if (iso) hidden++;
        const e = add({ id: 'e:' + it.id, kind: 'entry', item: it, label: it.name, fac: it.faculties[0], iso, r: 3.6 + Math.min(ks.length, 6) * 0.35 });
        enode.set(it.id, e);
        entries++;
        for (const k of ks) link(e, tnode.get(k), 'topic');
      }
      for (const [pid, s] of shown) {
        const pn = add({ id: 'p:' + pid, kind: 'person', pid, person: s.p, label: s.p.n, fac: s.fac, count: s.hits.length,
          iso: !s.hits.length && !s.entries.length,
          topics: s.hits.map((t) => tnode.get(t).label), leads: s.entries.length, r: 4.2 + Math.sqrt(s.hits.length + s.entries.length) * 1.4 });
        for (const t of s.hits) link(pn, tnode.get(t), 'interest');
        for (const id of s.entries) if (enode.has(id)) link(pn, enode.get(id), 'lead');
      }
      const isoPeople = [...shown.values()].filter((x) => !x.hits.length && !x.entries.length).length;
      meta = { mode: 'topics', isolated: hidden, isoPeople, topics: tnode.size, entries, people: shown.size };
    }

    // pid → { p, fac, hits: topics in their interests, entries: entry ids in view they lead }.
    // People on entries in view, plus everyone else passing the search and filters (opts.extraPeople,
    // e.g. researchers with no lab). Those with no matching topic and no entry go in the outer ring.
    function choosePeople(items, tnode) {
      const P = opts.people();
      const out = new Map();
      const rank = new Map([...tnode.keys()].map((t, i) => [t, i]));
      const hitsOf = (p) => topicsIn((p.k || []).map((k) => k.toLowerCase().trim()), tnode, rank);
      for (const it of items) for (const [pid] of it.people || []) {
        if (!P[pid]) continue;
        if (!out.has(pid)) out.set(pid, { p: P[pid], fac: P[pid].f || it.faculties[0], hits: hitsOf(P[pid]), entries: [] });
        out.get(pid).entries.push(it.id);
      }
      for (const pid of opts.extraPeople ? opts.extraPeople() : []) {
        if (out.has(pid) || !P[pid]) continue;
        out.set(pid, { p: P[pid], fac: P[pid].f, hits: hitsOf(P[pid]), entries: [] });
      }
      return out;
    }

    // Everyone linked to an entry in view, or with sharedOnly just the people on two or more entries in
    // view, who are the ones that connect entries.
    function buildPeople() {
      const P = opts.people();
      const counts = new Map();
      for (const it of items) for (const [pid] of it.people || []) if (P[pid]) counts.set(pid, (counts.get(pid) || 0) + 1);
      const min = sharedOnly ? 2 : 1;
      const pnode = new Map();
      for (const [pid, c] of counts) {
        if (c < min) continue;
        const p = P[pid];
        pnode.set(pid, add({ id: 'p:' + pid, kind: 'person', pid, person: p, label: p.n, count: c, r: 3.6 + Math.sqrt(c) * 2 }));
      }
      let hidden = 0, isolated = 0, entries = 0;
      for (const it of items) {
        const ps = [...new Set((it.people || []).map(([pid]) => pid))].filter((pid) => pnode.has(pid));
        // With sharedOnly the point is to see what connects entries, so unconnected ones are left out;
        // otherwise they sit in the outer ring.
        if (!ps.length && sharedOnly) { hidden++; continue; }
        if (!ps.length) isolated++;
        const e = add({ id: 'e:' + it.id, kind: 'entry', item: it, label: it.name, fac: it.faculties[0], iso: !ps.length, r: 3.4 + Math.min(ps.length, 6) * 0.3 });
        entries++;
        for (const pid of ps) {
          const pn = pnode.get(pid);
          pn.fac = pn.fac || it.faculties[0]; // colour a person by the faculty of their first entry
          link(e, pn, 'person');
        }
      }
      // Researchers not linked to any entry in view (e.g. no lab), also in the outer ring.
      let isoPeople = 0;
      if (!sharedOnly) for (const pid of opts.extraPeople ? opts.extraPeople() : []) {
        if (pnode.has(pid) || !P[pid]) continue;
        const p = P[pid];
        pnode.set(pid, add({ id: 'p:' + pid, kind: 'person', pid, person: p, label: p.n, count: 0, fac: p.f, iso: true, r: 3.6 }));
        isoPeople++;
      }
      meta = { mode: 'people', hidden, isolated, isoPeople, people: pnode.size, entries, min };
    }

    function buildStructure() {
      const rootN = add({ id: 'root', kind: 'root', label: 'York University', r: 14, depth: 0 });
      rootN.fx = 0; rootN.fy = 0;
      const facCount = new Map(), deptCount = new Map();
      for (const it of items) {
        const f = it.faculties[0];
        facCount.set(f, (facCount.get(f) || 0) + 1);
        const d = it.departments && it.departments[0];
        if (d) deptCount.set(f + '|' + d, (deptCount.get(f + '|' + d) || 0) + 1);
      }
      const facN = new Map();
      for (const [f, c] of facCount) {
        const n = add({ id: 'f:' + f, kind: 'faculty', label: opts.facultyShort(f), full: f, fac: f, count: c, r: 7 + Math.sqrt(c) * 1.05, depth: 1 });
        facN.set(f, n); link(rootN, n, 'tree');
      }
      const deptN = new Map();
      for (const [key, c] of deptCount) {
        if (c < 2) continue;
        const [f, d] = key.split('|');
        const n = add({ id: 'd:' + key, kind: 'dept', label: d.replace(/^(Department|School) of /, ''), full: d, fac: f, count: c, r: 3.5 + Math.sqrt(c) * 0.95, depth: 2 });
        deptN.set(key, n); link(facN.get(f), n, 'tree');
      }
      for (const it of items) {
        const f = it.faculties[0];
        const d = it.departments && it.departments[0];
        const e = add({ id: 'e:' + it.id, kind: 'entry', item: it, label: it.name, fac: f, r: 3.4, depth: 3 });
        const parent = (d && deptN.get(f + '|' + d)) || facN.get(f);
        link(parent, e, 'tree');
        // Cross-appointments: faint links to other faculties
        for (const f2 of it.faculties.slice(1)) if (facN.has(f2)) link(facN.get(f2), e, 'cross');
      }
      meta = { mode: 'structure', faculties: facN.size, depts: deptN.size, entries: items.length, hidden: 0 };
    }
  }

  // Every force setting, per node and per link, as typed arrays for graph-physics.js.
  const PHYS_ARRAYS = ['x', 'y', 'fx', 'fy', 'g', 'charge', 'cr', 'xs', 'rr', 'rs', 'src', 'tgt', 'dist', 'str'];
  function physics({ nodes, links, neighbors }, mode) {
    const n = nodes.length, network = mode === 'topics' || mode === 'people';
    const F = (k) => new Float64Array(k);
    const m = {
      x: F(n), y: F(n), fx: F(n).fill(NaN), fy: F(n).fill(NaN), g: new Uint8Array(n),
      charge: F(n), cr: F(n), xs: F(n), rr: F(n), rs: F(n),
      src: new Int32Array(links.length), tgt: new Int32Array(links.length), dist: F(links.length), str: F(links.length),
      // Charge is the costly force (a quadtree walk per node per tick); a big graph (the full network has
      // ~3,000 nodes) uses a coarser approximation, and settles in fewer steps once it's on screen.
      theta: network && n > 1500 ? 1.2 : 0.9,
      distanceMax: network ? 420 : 500,
      alphaDecay: n > 1500 ? 0.045 : 0.028,
    };
    // Network: unconnected nodes (group 1) sit in a band around the network, set wide enough to keep a
    // gap; they're left out of the charge and only collide among themselves.
    const linked = nodes.filter((d) => !d.iso).length;
    const isoRing = Math.sqrt(linked) * 14.5 + 110;
    // Structure: York → faculty → department → entry in rings.
    const ring = Math.max(260, Math.sqrt(n) * 17);
    const radius = [0, ring * 0.3, ring * 0.64, ring];
    nodes.forEach((d, i) => {
      d.i = i;
      m.x[i] = d.x; m.y[i] = d.y;
      if (d.fx != null) { m.fx[i] = d.fx; m.fy[i] = d.fy; }
      if (network) {
        m.g[i] = d.iso ? 1 : 0;
        m.charge[i] = d.kind === 'topic' ? -60 - d.count * 6 : d.kind === 'person' ? -30 - d.count * 8 : -16;
        m.cr[i] = d.r + (d.kind === 'entry' ? 1.2 : 3);
        m.xs[i] = d.iso ? 0 : 0.045;
        m.rr[i] = isoRing; m.rs[i] = d.iso ? 0.5 : 0;
      } else {
        m.charge[i] = d.kind === 'faculty' ? -260 : d.kind === 'dept' ? -60 : -9;
        m.cr[i] = d.r + 1.5;
        m.rr[i] = radius[d.depth] || 0; m.rs[i] = d.depth === 3 ? 0.35 : 0.8;
      }
    });
    links.forEach((l, k) => {
      m.src[k] = l.source.i; m.tgt[k] = l.target.i;
      if (network) {
        m.dist[k] = 26 + l.target.r * 1.6;
        m.str[k] = 0.9 / Math.min(neighbors.get(l.source.id).size, neighbors.get(l.target.id).size);
      } else {
        m.dist[k] = l.kind === 'cross' ? ring * 0.8 : l.target.depth === 3 ? 18 : l.target.depth === 2 ? 60 : radius[1];
        m.str[k] = l.kind === 'cross' ? 0.004 : l.target.depth === 3 ? 0.7 : 0.25;
      }
    });
    return m;
  }

  // Start each node without a place near a neighbour that has one (or at random), so the layout settles fast.
  function seed({ nodes, neighbors }, random = Math.random) {
    const spread = Math.sqrt(nodes.length) * 14;
    for (const n of nodes) {
      if (n.x != null) continue;
      const nb = neighbors.get(n.id);
      const anchor = nb && [...nb].find((x) => x.x != null);
      if (anchor) { n.x = anchor.x + (random() - .5) * 40; n.y = anchor.y + (random() - .5) * 40; }
      else { const a = random() * Math.PI * 2, r = random() * spread; n.x = Math.cos(a) * r; n.y = Math.sin(a) * r; }
    }
  }

  // FNV-1a over the sorted node ids, plus an order-independent sum over the links.
  function layoutKey({ nodes, links }) {
    const order = nodes.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const rank = new Map(order.map((n, i) => [n, i]));
    let h = 0x811c9dc5, l = 0;
    for (const n of order) {
      for (let i = 0; i < n.id.length; i++) h = Math.imul(h ^ n.id.charCodeAt(i), 0x01000193);
      h = Math.imul(h ^ 10, 0x01000193);
    }
    for (const { source, target } of links) l = (l + Math.imul(rank.get(source) * 8191 + rank.get(target) + 1, 0x9e3779b1)) | 0;
    return { key: `${nodes.length}-${links.length}-${(h >>> 0).toString(36)}-${(l >>> 0).toString(36)}`, order };
  }

  scope.GraphModel = { build, seed, physics, layoutKey, PHYS_ARRAYS };
})(globalThis);
