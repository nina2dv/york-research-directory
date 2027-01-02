/* York Research Directory — network graph (canvas + d3-force/zoom).
 *
 * Three modes:
 *   topics     — entries linked to the research topics they share (bipartite). With
 *                { people: true }, people on those entries join, linked to the topics that match the
 *                research interests on their York profile.
 *   people     — entries linked to the people who lead them (bipartite), so a professor on several
 *                entries ties them together.
 *   structure  — York → faculty → department → entry, laid out in rings.
 *
 * What the graph contains comes from graph-model.js; where the nodes go comes from graph-physics.js.
 *
 * Usage: const g = ResearchGraph.create(rootEl, options); g.setData(items, mode, { layout });
 *   options.worker: a promise of the physics worker, or of null to run the physics on the page
 *   layout: { key, xy }, a finished layout, used if it was made for exactly this graph (graph-layout-*.js)
 */
(function () {
  'use strict';

  function create(root, opts) {
    const canvas = root.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const tip = root.querySelector('.g-tip');
    const d3 = window.d3;

    let W = 0, H = 0, dpr = 1;
    let nodes = [], links = [], byId = new Map(), neighbors = new Map();
    let transform = d3.zoomIdentity;
    // On a small screen, zoomed out, dots are drawn (and hit-tested) at least ~3px across so they
    // can be seen and tapped; at normal zoom this changes nothing.
    let minR = 0;
    const R = (n) => Math.max(n.r, minR / transform.k);
    let hover = null, focusFac = null, mode = 'topics';
    // Touch has no hover, so the first tap on a node selects it (its card shows and its connections light
    // up) and a second tap acts on it; tapping empty space clears the selection.
    let selected = null, lastPointer = 'mouse';
    let colors = {}, fontFam = 'sans-serif';
    let meta = { hidden: 0, topics: 0, entries: 0 };
    let needsFit = true, job = 0, warming = false, fitOnReady = false;
    let showPeople = false, sharedOnly = false;

    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // The layout physics (graph-physics.js) runs in a Web Worker when one is given, so it never competes
    // with drawing, hovering or dragging; otherwise the same code runs here. It reports positions in
    // node order, tagged with the job of the setData call they belong to.
    let send;
    function onPhysics(m) {
      if (m.type !== 'pos' || m.job !== job) return;
      const xy = m.xy;
      if (xy.length !== nodes.length * 2) return;
      const held = dragged && dragged.live ? dragged.n : null;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n === held) continue; // follows the pointer directly
        n.x = xy[2 * i]; n.y = xy[2 * i + 1];
      }
      moved();
      if (m.ready) {
        warming = false;
        if (fitOnReady) { fit(false); needsFit = false; }
      }
      requestDraw();
    }
    // The worker may still be starting when the first graph is drawn; messages wait for it.
    let queue = [];
    send = (msg, transfer) => queue.push([msg, transfer]);
    opts.worker.then((worker) => {
      if (worker) {
        worker.onmessage = (e) => onPhysics(e.data);
        send = (msg, transfer) => worker.postMessage(msg, transfer || []);
      } else {
        const handle = window.GraphPhysics(d3, (msg) => onPhysics(msg), true);
        send = (msg) => setTimeout(() => handle(msg), 0);
      }
      queue.forEach((args) => send(...args));
      queue = null;
    }).catch(opts.onPhysicsError);

    // Drag a node to move it; it's held under the pointer while dragging and rejoins the layout when let
    // go. Registered before
    // zoom so a press on a node drags it, and a press on empty space pans. A press that moves less
    // than 4px is still a click.
    let dragged = null;
    const drag = d3.drag()
      .container(canvas)
      // Mouse only. On touch, d3-drag would claim any finger that lands near a dot, so zoom never saw it
      // and pinching didn't work; there one finger pans, two pinch, and a tap selects.
      .filter((e) => e.type === 'mousedown' && !e.ctrlKey && !e.button)
      .clickDistance(4)
      .subject((e) => {
        const [x, y] = transform.invert([e.x, e.y]);
        const n = pickAt(x, y);
        return n && n.kind !== 'root' ? n : null;
      })
      .on('start', (e) => {
        const n = e.subject;
        dragged = { n, x0: n.x, y0: n.y, sx: e.x, sy: e.y };
        hover = n; if (!selected) hideTip();
      })
      .on('drag', (e) => {
        if (!dragged) return;
        const { n, x0, y0, sx, sy } = dragged;
        // Only a real drag (past the 4px click distance) wakes the graph, so a click doesn't move anything.
        if (!dragged.live) {
          if (Math.hypot(e.x - sx, e.y - sy) < 4) return;
          dragged.live = true;
          canvas.classList.add('is-dragging');
          selected = null; hideTip();
        }
        n.fx = n.x = x0 + (e.x - sx) / transform.k;
        n.fy = n.y = y0 + (e.y - sy) / transform.k;
        moved();
        // While dragging, the node's own links pull much harder, so its neighbours follow it closely, and
        // the whole graph stays lively around it.
        send({ type: 'drag', i: n.i, x: n.fx, y: n.fy, boost: !reduceMotion });
        requestDraw();
      })
      .on('end', () => {
        const d = dragged;
        dragged = null; canvas.classList.remove('is-dragging');
        if (!d || !d.live) return; // a click: nothing moved
        // Let go: the node stays about where it was dropped, but forces (and its neighbours) move it again.
        d.n.fx = d.n.fy = null;
        send({ type: 'release', i: d.n.i, unpin: true });
      });

    // Keep at least a strip of the graph on screen, so it can't be panned out of sight.
    let box = null; // worked out again only when nodes have moved, not on every step of a zoom
    function moved() { box = null; }
    function bounds() {
      if (box) return box;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of nodes) {
        if (n.x < x0) x0 = n.x; if (n.x > x1) x1 = n.x;
        if (n.y < y0) y0 = n.y; if (n.y > y1) y1 = n.y;
      }
      return (box = x0 <= x1 ? { x0, y0, x1, y1 } : null);
    }
    const zoom = d3.zoom()
      .scaleExtent([0.08, 10])
      .clickDistance(4)
      .constrain((t) => {
        const b = nodes.length && W ? bounds() : null;
        if (!b) return t;
        const m = Math.min(80, W / 4, H / 4);
        const sx0 = t.applyX(b.x0), sx1 = t.applyX(b.x1), sy0 = t.applyY(b.y0), sy1 = t.applyY(b.y1);
        const dx = sx1 < m ? m - sx1 : sx0 > W - m ? W - m - sx0 : 0;
        const dy = sy1 < m ? m - sy1 : sy0 > H - m ? H - m - sy0 : 0;
        return dx || dy ? d3.zoomIdentity.translate(t.x + dx, t.y + dy).scale(t.k) : t;
      })
      .on('zoom', (e) => { transform = e.transform; if (selected && !tip.hidden) placeTip(selected); requestDraw(); });
    const sel = d3.select(canvas).call(drag).call(zoom).on('dblclick.zoom', null);

    /* ---------------------------------------------------------- colours */
    function readColors() {
      const cs = getComputedStyle(root);
      const v = (n) => cs.getPropertyValue(n).trim();
      colors = {
        surface: v('--surface'), text: v('--text'), text2: v('--text-2'), text3: v('--text-3'),
        border: v('--border-strong'), brand: v('--brand'),
      };
      fontFam = getComputedStyle(document.body).fontFamily;
      labels = null;
    }
    const facColor = (fac) => opts.facultyColor(fac);

    /* ---------------------------------------------------------- sizing */
    function resize() {
      const r = root.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const d = Math.min(window.devicePixelRatio || 1, 2);
      // Setting the canvas size clears it, so only do it when the size really changed: while a new
      // layout warms up, the previous picture stays on screen instead of a blank canvas.
      if (r.width === W && r.height === H && d === dpr) return;
      dpr = d; W = r.width; H = r.height;
      minR = W < 560 ? 1.6 : 0;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      requestDraw();
    }
    new ResizeObserver(() => { const had = W; resize(); if (!had && nodes.length && !warming) fit(false); }).observe(root);

    /* ---------------------------------------------------------- build */
    function setData(items, m, o = {}) {
      mode = m || mode;
      showPeople = !!o.people;
      sharedOnly = !!o.sharedOnly;
      readColors();
      const prev = byId;
      const model = window.GraphModel.build(items, { mode, showPeople, sharedOnly }, opts, prev);
      ({ nodes, links, byId, neighbors, meta } = model);
      prepareDraw();
      const fresh = needsFit || prev.size === 0;
      job++;
      moved();
      hover = null; selected = null; hideTip();

      // The unfiltered graphs come with a finished layout (graph-layout-*.js), so they show at once and
      // the physics only wakes when a node is dragged.
      const ready = fresh && o.layout ? window.GraphModel.layoutKey(model) : null;
      if (ready && ready.key === o.layout.key) {
        ready.order.forEach((n, i) => { n.x = o.layout.xy[2 * i]; n.y = o.layout.xy[2 * i + 1]; });
        moved();
        warming = false; fitOnReady = false;
        if (W) { fit(false); needsFit = false; }
        startLayout(model, { warm: 0, alpha: 0 });
        requestDraw();
        return meta;
      }

      window.GraphModel.seed(model);
      moved();

      // An update to a graph already on screen keeps it moving: existing nodes keep their places and new
      // ones start next to a neighbour. A new graph is warmed up first (in the worker), so its first frame
      // is already readable; nothing is drawn until then, as a half-settled frame would sit still.
      const warm = !fresh && !reduceMotion ? 0 : reduceMotion ? 300 : 140;
      warming = warm > 0;
      fitOnReady = fresh;
      startLayout(model, { warm, alpha: fresh ? 0.25 : 0.35 });
      return meta;
    }
    function startLayout(model, { warm, alpha }) {
      const msg = window.GraphModel.physics(model, mode);
      Object.assign(msg, { type: 'set', job, warm, alpha, reduceMotion });
      send(msg, window.GraphModel.PHYS_ARRAYS.map((k) => msg[k].buffer));
    }

    /* ---------------------------------------------------------- draw */
    let raf = 0;
    function requestDraw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }

    // Nodes and links sorted once per graph into the groups they're drawn in, as setting colours and
    // starting paths is what costs time, not the number of dots in a path.
    let entryGroups = [], personGroups = [], topicNodes = [], otherNodes = [];
    let baseLinks = [], interestLinks = [], crossLinks = [];
    function prepareDraw() {
      const byFac = (kind) => {
        const groups = new Map();
        for (const n of nodes) if (n.kind === kind) (groups.get(n.fac) || groups.set(n.fac, []).get(n.fac)).push(n);
        return [...groups];
      };
      entryGroups = byFac('entry'); personGroups = byFac('person');
      topicNodes = nodes.filter((n) => n.kind === 'topic');
      otherNodes = nodes.filter((n) => n.kind === 'faculty' || n.kind === 'dept' || n.kind === 'root');
      interestLinks = links.filter((l) => l.kind === 'interest');
      crossLinks = links.filter((l) => l.kind === 'cross');
      baseLinks = links.filter((l) => l.kind !== 'interest' && l.kind !== 'cross');
      active = { of: null, set: null };
      labels = null;
    }

    // The highlighted nodes, worked out when what's highlighted changes rather than on every frame.
    let active = { of: null, set: null };
    function activeSet() {
      const of = hover || focusFac;
      if (active.of !== of) { active = { of, set: findActive() }; labels = null; }
      return active.set;
    }
    function findActive() {
      if (hover) {
        const s = new Set([hover]);
        const nb = neighbors.get(hover.id);
        if (nb) nb.forEach((x) => s.add(x));
        // In structure mode, also light up the path to the root.
        if (mode === 'structure') {
          let cur = hover;
          for (let i = 0; i < 3; i++) {
            const parent = [...(neighbors.get(cur.id) || [])].find((x) => x.depth === cur.depth - 1);
            if (!parent) break; s.add(parent); cur = parent;
          }
        }
        return s;
      }
      if (focusFac) {
        const s = new Set();
        for (const n of nodes) if (n.fac === focusFac) s.add(n);
        if (mode !== 'structure') for (const n of [...s]) neighbors.get(n.id)?.forEach((x) => (x.kind === 'topic' || x.kind === 'person') && s.add(x));
        else s.add(byId.get('root'));
        return s;
      }
      return null;
    }

    // What may be labelled, most important first: { n, size, weight, color, force, text, tw }. Built when the
    // graph, the highlight or the theme changes, or entries start to be labelled; tw is measured when needed.
    let labels = null, labelsWithEntries = false;
    function labelList(act, withEntries) {
      if (labels && labelsWithEntries === withEntries) return labels;
      labelsWithEntries = withEntries;
      const cands = [];
      for (const n of nodes) {
        if (act && !act.has(n)) continue;
        let pri = 0, size = 11, weight = 500, color = colors.text2, force = false;
        if (n === hover) { pri = 1e6; force = true; weight = 600; color = colors.text; size = 12; }
        else if (n.kind === 'root') { pri = 1e5; size = 13; weight = 600; color = colors.text; force = true; }
        else if (n.kind === 'faculty') { pri = 5e4 + n.count; size = 12.5; weight = 600; color = colors.text; }
        else if (n.kind === 'person') { pri = mode === 'people' ? 1e3 + n.count * 10 : 300 + n.count; // topics stay the overview's labels
           size = 11 + Math.min(n.count, 12) * 0.15; color = colors.text; weight = n.count > 3 ? 600 : 500; }
        else if (n.kind === 'topic') { pri = 1e3 + n.count * 10; size = 11 + Math.min(n.count, 30) * 0.06; color = colors.text; weight = n.count > 10 ? 600 : 500; }
        else if (n.kind === 'dept') { pri = 500 + n.count; size = 10.5; }
        else if (n.kind === 'entry') {
          if (!withEntries) continue;
          pri = 100; size = 10.5;
        }
        let text = n.label || '';
        if (text.length > 42 && n !== hover) text = text.slice(0, 40) + '…';
        cands.push({ n, pri, font: `${weight} ${size}px ${fontFam}`, size, color, force, text, tw: 0 });
      }
      return (labels = cands.sort((a, b) => b.pri - a.pri));
    }

    function draw() {
      if (!W || warming) return;
      const k = transform.k;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.translate(transform.x, transform.y);
      ctx.scale(k, k);

      const act = activeSet();
      const dimA = 0.1;
      // The part of the graph on screen, with room for the biggest dot; nothing outside it is drawn.
      const pad = 40 + 4 / k;
      const vx0 = -transform.x / k - pad, vy0 = -transform.y / k - pad;
      const vx1 = (W - transform.x) / k + pad, vy1 = (H - transform.y) / k + pad;
      const inView = (n) => n.x > vx0 && n.x < vx1 && n.y > vy0 && n.y < vy1;
      const line = ({ source: a, target: b }) => {
        if ((a.x < vx0 && b.x < vx0) || (a.x > vx1 && b.x > vx1) || (a.y < vy0 && b.y < vy0) || (a.y > vy1 && b.y > vy1)) return;
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      };

      // Structure rings (subtle guides)
      if (mode === 'structure') {
        const ring = Math.max(260, Math.sqrt(nodes.length) * 17);
        ctx.setLineDash([3 / k, 5 / k]);
        ctx.strokeStyle = colors.border; ctx.globalAlpha = 0.6; ctx.lineWidth = 1 / k;
        for (const r of [ring * 0.3, ring * 0.64, ring]) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); }
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }

      // Links: base layer in one path
      ctx.lineWidth = Math.max(0.6 / k, 0.35);
      ctx.strokeStyle = colors.text3;
      ctx.globalAlpha = act ? 0.05 : (mode === 'structure' ? 0.28 : mode === 'people' ? 0.3 : 0.16);
      ctx.beginPath(); baseLinks.forEach(line); ctx.stroke();
      // person → topic (research interest) links, dashed
      if (interestLinks.length && !act) {
        ctx.setLineDash([3 / k, 3 / k]); ctx.globalAlpha = 0.3;
        ctx.beginPath(); interestLinks.forEach(line); ctx.stroke(); ctx.setLineDash([]);
      }
      // cross-appointment links, dashed
      if (crossLinks.length && !act) {
        ctx.setLineDash([2 / k, 4 / k]); ctx.globalAlpha = 0.18;
        ctx.beginPath(); crossLinks.forEach(line); ctx.stroke(); ctx.setLineDash([]);
      }
      // Highlighted links, coloured by their entry's faculty
      if (act) {
        ctx.globalAlpha = 0.75; ctx.lineWidth = Math.max(1.2 / k, 0.5);
        const byColor = new Map();
        for (const l of links) {
          const on = hover ? (l.source === hover || l.target === hover || (mode === 'structure' && act.has(l.source) && act.has(l.target) && l.kind === 'tree' && l.target.depth < 3))
            : (act.has(l.source) && act.has(l.target));
          if (!on) continue;
          const fac = l.source.kind === 'entry' || l.source.kind === 'person' ? l.source.fac : l.target.fac;
          const c = fac ? facColor(fac) : colors.text2;
          (byColor.get(c) || byColor.set(c, []).get(c)).push(l);
        }
        for (const [c, ls] of byColor) { ctx.strokeStyle = c; ctx.beginPath(); ls.forEach(line); ctx.stroke(); }
      }
      ctx.globalAlpha = 1;

      // Nodes: one path per group (kind and colour), and per dim state while something is highlighted.
      const dot = (n) => { const r = R(n); ctx.moveTo(n.x + r, n.y); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); };
      // A rounded square, so people read differently from entries (dots) and topics (rings).
      const square = (n) => {
        const h = R(n) * 0.9;
        // Under ~3px the round corners can't be seen, and plain squares draw much faster.
        if (ctx.roundRect && h * k > 1.6) ctx.roundRect(n.x - h, n.y - h, h * 2, h * 2, h * 0.45); else ctx.rect(n.x - h, n.y - h, h * 2, h * 2);
      };
      const group = (list, shape, fill, stroke, width) => {
        ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = width;
        for (const on of act ? [false, true] : [true]) {
          ctx.globalAlpha = on ? 1 : dimA;
          ctx.beginPath();
          for (const n of list) if (inView(n) && (!act || act.has(n) === on)) shape(n);
          ctx.fill(); ctx.stroke();
        }
      };
      const ringW = (minR ? 0.7 : 1.5) / k; // thinner outline on small dots, so the colour shows
      for (const [fac, list] of entryGroups) group(list, dot, facColor(fac), colors.surface, ringW);
      group(topicNodes, dot, colors.surface, colors.text2, Math.max(2 / k, 1));
      for (const [fac, list] of personGroups) group(list, square, colors.surface, fac ? facColor(fac) : colors.text2, Math.max(2.2 / k, 1.1));
      for (const n of otherNodes) {
        if (n.kind === 'faculty') group([n], dot, facColor(n.fac), colors.surface, 3 / k);
        else if (n.kind === 'dept') group([n], dot, colors.surface, facColor(n.fac), Math.max(2 / k, 1));
        else group([n], dot, colors.text, colors.surface, 4 / k);
      }
      if (hover) {
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(hover.x, hover.y, R(hover) + 3.5 / k, 0, Math.PI * 2);
        ctx.lineWidth = 2 / k; ctx.strokeStyle = colors.text; ctx.stroke();
      }

      // Labels: constant on-screen size, placed greedily by priority so they never overlap.
      const placed = [];
      // A little air between labels, and fewer of them when zoomed out, so the overview reads
      // as the main topics rather than a wall of text. Zooming in reveals the rest.
      const GAP = 6;
      // Fewer labels on a small canvas (a phone), so they don't pile on top of each other.
      const few = Math.max(10, Math.round(28 * Math.min(1, (W * H) / (900 * 600))));
      const maxLabels = k < 1.2 ? few : k < 2.2 ? few * 2 + 4 : Infinity;
      const overlaps = (r) => placed.some((q) => r.x0 - GAP < q.x1 && r.x1 + GAP > q.x0 && r.y0 - GAP / 2 < q.y1 && r.y1 + GAP / 2 > q.y0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
      for (const c of labelList(act, k > 2.2 || !!(hover && act.size < 30))) {
        if (!c.force && placed.length >= maxLabels) break; // forced labels sort first
        const n = c.n;
        if (n === selected && !tip.hidden) continue; // its card already shows the full name
        let sx = n.x * k + transform.x;
        const sy = (n.y + R(n)) * k + transform.y + 3;
        if (sy > H || sy + c.size < 0 || (n !== hover && (sx < -400 || sx > W + 400))) continue;
        if (!c.tw) { ctx.font = c.font; c.tw = ctx.measureText(c.text).width; }
        const tw = c.tw;
        // The selected node's full name stays on screen even when the node is near an edge.
        if (n === hover && tw + 8 < W) sx = Math.max(tw / 2 + 4, Math.min(W - tw / 2 - 4, sx));
        if (sx + tw / 2 < 0 || sx - tw / 2 > W) continue;
        if (!c.force && (sx - tw / 2 < 2 || sx + tw / 2 > W - 2)) continue; // no labels cut off at the edge
        const r = { x0: sx - tw / 2 - 2, x1: sx + tw / 2 + 2, y0: sy - 1, y1: sy + c.size + 2 };
        if (!c.force && overlaps(r)) continue;
        placed.push(r);
        ctx.font = c.font;
        ctx.lineWidth = 3.5; ctx.strokeStyle = colors.surface; ctx.globalAlpha = 0.92;
        ctx.strokeText(c.text, sx, sy);
        ctx.globalAlpha = 1; ctx.fillStyle = c.color;
        ctx.fillText(c.text, sx, sy);
      }
      ctx.globalAlpha = 1;
    }

    /* ---------------------------------------------------------- interaction */
    function toGraph(ev) {
      const [px, py] = d3.pointer(ev, canvas);
      const [x, y] = transform.invert([px, py]);
      return { x, y, px, py };
    }
    function pickAt(x, y) {
      let best = null, bestD = Infinity;
      const slop = (lastPointer === 'mouse' ? 6 : 14) / transform.k; // fingers are less exact than a mouse
      for (const n of nodes) {
        const dx = n.x - x, dy = n.y - y, d = Math.sqrt(dx * dx + dy * dy) - R(n);
        if (d < slop && d < bestD) { best = n; bestD = d; }
      }
      return best;
    }
    function pick(ev) {
      const p = toGraph(ev);
      return { node: pickAt(p.x, p.y), p };
    }

    const entries = (c) => `${c.toLocaleString()} ${c === 1 ? 'entry' : 'entries'}`;
    function tipHTML(n) {
      const esc = opts.escape;
      if (n.kind === 'entry') {
        const it = n.item;
        return `<div class="k"><span class="dot" style="--c:${facColor(n.fac)}"></span>${esc(opts.facultyShort(n.fac))} · ${esc(it.type)}</div>
          <b>${esc(it.name)}</b>${it.lead ? esc(it.lead) : ''}<div class="h">Click to open</div>`;
      }
      if (n.kind === 'person') {
        const p = n.person;
        const where = [p.t, p.d && !/^faculty of\b/i.test(p.d) ? p.d : '', p.f].filter(Boolean).join(' · ');
        const what = n.topics
          ? [n.leads ? `Leads ${entries(n.leads)} in view` : 'Not linked to an entry in view',
            n.topics.length ? `Interests: ${esc(n.topics.join(', '))}` : ''].filter(Boolean).join('<br>')
          : n.count ? `${entries(n.count)} in view` : 'Not linked to an entry in view';
        return `<div class="k"><span class="dot" style="--c:${facColor(n.fac)}"></span>Person</div><b>${esc(p.n)}</b>${where ? esc(where) + '<br>' : ''}${what}<div class="h">Click to open their profile</div>`;
      }
      if (n.kind === 'topic') {
        const ppl = [...(neighbors.get(n.id) || [])].filter((x) => x.kind === 'person').length;
        return `<div class="k">Research topic</div><b>${esc(n.label)}</b>${entries(n.count)} in view${ppl ? ` · ${ppl.toLocaleString()} ${ppl === 1 ? 'person' : 'people'} with it in their interests` : ''}<div class="h">Click to search this topic</div>`;
      }
      if (n.kind === 'faculty') return `<div class="k"><span class="dot" style="--c:${facColor(n.fac)}"></span>Faculty / unit</div><b>${esc(n.full)}</b>${entries(n.count)}<div class="h">Click to filter</div>`;
      if (n.kind === 'dept') return `<div class="k"><span class="dot" style="--c:${facColor(n.fac)}"></span>Department</div><b>${esc(n.full)}</b>${entries(n.count)}<div class="h">Click to zoom in</div>`;
      return `<b>York University</b>${entries(meta.entries)} in view`;
    }
    let tipFor = null, tipW = 0, tipH = 0; // written and measured once per node, not on every pointer move
    function showTip(n, p) {
      const touch = lastPointer !== 'mouse';
      if (tipFor !== n || tip.hidden) {
        const html = tipHTML(n);
        tip.innerHTML = touch ? html.replace('<div class="h">Click to ', '<div class="h">Tap again to ') : html;
        tip.hidden = false;
        tip.classList.toggle('is-touch', touch);
        tipFor = n; tipW = tip.offsetWidth; tipH = tip.offsetHeight;
      }
      if (touch) return placeTip(n);
      const tw = tipW, th = tipH;
      let x = p.px, y = p.py;
      if (x + tw + 24 > W) x = x - tw - 28;
      if (y + th + 24 > H) y = y - th - 28;
      moveTip(x + 14, y + 14);
    }
    // Moved with transform, not left/top: hover isn't user input, so moving a box by left/top counts as a
    // layout shift (CLS) every time the pointer moves over the graph.
    function moveTip(x, y) { tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; }
    // On touch the card sits above the node (clear of the finger), centred and kept inside the graph.
    function placeTip(n) {
      const [px, py] = transform.apply([n.x, n.y]);
      const tw = tip.offsetWidth, th = tip.offsetHeight, r = R(n) * transform.k;
      const x = Math.max(8, Math.min(W - tw - 8, px - tw / 2));
      // Not over the mode buttons along the top either.
      const top = (canvas.parentElement.querySelector('.g-top')?.offsetHeight || 0) + 18;
      let y = py - r - th - 12;
      if (y < top) y = Math.min(H - th - 8, py + r + 12);
      moveTip(x, y);
    }
    function hideTip() { if (!tip.hidden) tip.hidden = true; tipFor = null; }

    canvas.addEventListener('pointermove', (ev) => {
      if (ev.pointerType === 'mouse' && lastPointer !== 'mouse') { lastPointer = 'mouse'; selected = null; } // e.g. a laptop with a touch screen
      if (ev.pointerType !== 'mouse') return; // a finger moving is a pan or drag, never hover
      if (ev.buttons || dragged) return; // panning or dragging
      const { node, p } = pick(ev);
      if (node !== hover) { hover = node; requestDraw(); }
      canvas.classList.toggle('is-pointer', !!node);
      if (node) showTip(node, p); else hideTip();
    });
    // (A touch fires pointerleave as soon as the finger lifts; that mustn't clear a tap selection.)
    canvas.addEventListener('pointerleave', (ev) => { if (ev.pointerType !== 'mouse') return; hover = null; hideTip(); requestDraw(); });
    canvas.addEventListener('pointerdown', (ev) => { lastPointer = ev.pointerType || 'mouse'; });

    canvas.addEventListener('click', (ev) => {
      const { node, p } = pick(ev);
      if (lastPointer !== 'mouse') {
        if (!node || node.kind === 'root') {
          if (selected) { selected = null; hover = null; hideTip(); requestDraw(); }
          if (!node) return;
        } else if (node !== selected) {
          selected = hover = node; showTip(node, p); requestDraw();
          return;
        } else { selected = hover = null; hideTip(); requestDraw(); }
      }
      if (!node) return;
      if (node.kind === 'entry') opts.onOpen(node.item.id);
      else if (node.kind === 'topic') opts.onTopic(node.label);
      else if (node.kind === 'person') opts.onPerson(node.pid);
      else if (node.kind === 'faculty') opts.onFaculty(node.fac);
      else if (node.kind === 'dept') zoomTo(node, 3);
      else fit(true);
    });

    function zoomTo(n, k) {
      const t = d3.zoomIdentity.translate(W / 2 - n.x * k, H / 2 - n.y * k).scale(k);
      sel.transition().duration(reduceMotion ? 0 : 600).call(zoom.transform, t);
    }

    function fit(animate) {
      if (!nodes.length || !W) return;
      // On a small screen, fit the connected part and leave the outer ring of unconnected entries
      // just off the edges (pinch out to see it), so dots are big enough to tap.
      const small = W < 560;
      const core = small ? nodes.filter((n) => !n.iso) : nodes;
      const fitTo = core.length >= 2 ? core : nodes;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of fitTo) {
        x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r);
        x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r);
      }
      const box = canvas.parentElement;
      const padX = small ? 12 : 40;
      const padTop = small ? (box.querySelector('.g-top')?.offsetHeight || 60) + 16 : 70;
      // Room for the legend along the bottom (two rows when People are shown) and the label under the
      // lowest dot, which isn't part of the box above.
      const padBottom = Math.max(small ? 0 : 90, (box.querySelector('.g-bottom')?.offsetHeight || 40) + (small ? 16 : 40));
      const k = Math.min(4, Math.min((W - padX * 2) / (x1 - x0 || 1), (H - padTop - padBottom) / (y1 - y0 || 1)));
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const t = d3.zoomIdentity.translate(W / 2 - cx * k, H / 2 - cy * k + (padTop - padBottom) / 2).scale(k);
      if (animate && !reduceMotion) sel.transition().duration(600).call(zoom.transform, t);
      else sel.call(zoom.transform, t);
    }

    function zoomBy(f) { sel.transition().duration(reduceMotion ? 0 : 250).call(zoom.scaleBy, f); }

    function highlightFaculty(f) { focusFac = f; requestDraw(); }

    // Theme changes
    const onTheme = () => { readColors(); requestDraw(); };
    new MutationObserver(onTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onTheme);

    readColors();
    resize();

    return {
      setData,
      fit: () => fit(true),
      zoomIn: () => zoomBy(1.5),
      zoomOut: () => zoomBy(1 / 1.5),
      highlightFaculty,
      refit: () => { needsFit = true; },
      fitPending: () => needsFit,
      pause: () => { job++; warming = false; send({ type: 'stop' }); },
      resize,
    };
  }

  window.ResearchGraph = { create };
})();
