/* York Research Directory — graph layout physics (d3-force), run off the main thread.
 *
 * graph.js builds the nodes and links and works out every force setting per node and per link; this file
 * only runs the simulation and reports positions. It normally runs in a Web Worker, so the layout never
 * competes with drawing, hovering or dragging. If a worker can't be started, graph.js runs the same code on
 * the main thread instead (window.GraphPhysics).
 *
 * Messages in:
 *   { type: 'set', job, x, y, fx, fy, g, charge, cr, xs, rr, rs, src, tgt, dist, str,
 *     theta, distanceMax, alphaDecay, warm, alpha, reduceMotion }
 *       A new graph (per-node and per-link arrays; fx/fy are NaN unless the node is pinned; g is 1 for the
 *       unconnected nodes in the outer ring). warm > 0 runs that many steps before the first report.
 *       alpha 0 leaves a finished layout as it is until a node is dragged.
 *   { type: 'drag', i, x, y, boost }  pin node i at (x, y); boost: pull its neighbours harder while dragging
 *   { type: 'release', i, unpin }     the drag ended; unpin lets the node go again
 *   { type: 'stop' }
 * Messages out:
 *   { type: 'pos', job, xy: Float32Array [x0, y0, x1, y1, …], ready }  ready: first report after warm-up
 */
/* global WorkerGlobalScope */
(function (scope) {
  'use strict';

  // The warm-up runs in short slices, so a newer graph (the user switching modes quickly) cancels it at
  // once instead of queueing behind it. On the page itself (no worker) the slices are kept under a frame.
  function GraphPhysics(d3, post, onPage) {
    const SLICE = onPage ? 12 : 40;
    let sim = null, nodes = [], links = [], job = 0, running = false, timer = 0;
    let str = null, boosted = -1;

    // Like d3's own timer, one step per frame (~16ms), so the motion looks the same as before.
    function loop() {
      timer = 0;
      if (!sim) return;
      if (sim.alpha() < sim.alphaMin() && sim.alphaTarget() === 0) { running = false; return; }
      const t0 = performance.now();
      sim.tick();
      report(false);
      timer = setTimeout(loop, Math.max(0, 16 - (performance.now() - t0)));
    }
    function start() { running = true; if (!timer) timer = setTimeout(loop, 0); }
    function halt() { running = false; clearTimeout(timer); timer = 0; }

    function report(ready) {
      const xy = new Float32Array(nodes.length * 2);
      for (let i = 0; i < nodes.length; i++) { xy[2 * i] = nodes[i].x; xy[2 * i + 1] = nodes[i].y; }
      post({ type: 'pos', job, xy, ready }, [xy.buffer]);
    }

    // A force that only acts on the nodes in group g (0: the network, 1: the outer ring).
    function only(g, force) {
      const f = (alpha) => force(alpha);
      f.initialize = (ns, random) => force.initialize(ns.filter((d) => d.g === g), random);
      return f;
    }

    function set(m) {
      halt();
      job = m.job; boosted = -1; str = m.str;
      const n = m.x.length;
      nodes = new Array(n);
      for (let i = 0; i < n; i++) {
        const d = { x: m.x[i], y: m.y[i], g: m.g[i], c: m.charge[i], cr: m.cr[i], xs: m.xs[i], rr: m.rr[i], rs: m.rs[i] };
        if (!Number.isNaN(m.fx[i])) { d.fx = m.fx[i]; d.fy = m.fy[i]; }
        nodes[i] = d;
      }
      links = new Array(m.src.length);
      for (let i = 0; i < links.length; i++) links[i] = { source: m.src[i], target: m.tgt[i] };
      const ring = nodes.some((d) => d.g === 1);
      sim = d3.forceSimulation(nodes)
        .alphaDecay(m.alphaDecay).alphaMin(0.004).velocityDecay(0.38)
        .force('link', d3.forceLink(links).distance((l, i) => m.dist[i]).strength((l, i) => str[i]))
        .force('charge', only(0, d3.forceManyBody().strength((d) => d.c).distanceMax(m.distanceMax).theta(m.theta)))
        .force('collide', only(0, d3.forceCollide((d) => d.cr).iterations(1)))
        .force('collideRing', ring ? only(1, d3.forceCollide((d) => d.cr).iterations(1)) : null)
        .force('x', d3.forceX(0).strength((d) => d.xs))
        .force('y', d3.forceY(0).strength((d) => d.xs))
        .force('radial', d3.forceRadial((d) => d.rr).strength((d) => d.rs))
        .stop();
      const go = () => { if (!m.reduceMotion || !m.warm) { sim.alpha(m.alpha); start(); } };
      if (!m.warm) return go();
      sim.alpha(1);
      const mine = sim;
      let done = 0;
      const step = () => {
        if (sim !== mine) return; // a newer graph replaced this one
        const t0 = performance.now();
        while (done < m.warm && performance.now() - t0 < SLICE) { sim.tick(); done++; }
        if (done < m.warm) { timer = setTimeout(step, 0); return; }
        timer = 0;
        report(true);
        go();
      };
      step();
    }

    function setBoost(i) {
      boosted = i;
      sim.force('link').strength((l, k) => i >= 0 && (l.source.index === i || l.target.index === i) ? 0.6 : str[k]);
    }

    return function onMessage(m) {
      if (m.type === 'set') return set(m);
      if (!sim) return;
      if (m.type === 'drag') {
        const d = nodes[m.i];
        if (!d) return;
        d.fx = m.x; d.fy = m.y;
        if (m.boost && boosted !== m.i) { setBoost(m.i); sim.alphaTarget(0.45); }
        if (!running) start();
      } else if (m.type === 'release') {
        const d = nodes[m.i];
        if (d && m.unpin) { d.fx = undefined; d.fy = undefined; }
        if (boosted >= 0) setBoost(-1);
        sim.alphaTarget(0);
      } else if (m.type === 'stop') {
        halt();
      }
    };
  }

  // In a worker, take messages from the page; on the page, expose the constructor for the fallback.
  if (typeof WorkerGlobalScope !== 'undefined' && scope instanceof WorkerGlobalScope) {
    scope.importScripts('../vendor/d3-force-7.9.0.min.js');
    const handle = GraphPhysics(scope.d3, (msg, transfer) => scope.postMessage(msg, transfer));
    scope.onmessage = (e) => (e.data.type === 'ping' ? scope.postMessage({ type: 'pong' }) : handle(e.data));
  } else {
    scope.GraphPhysics = GraphPhysics;
  }
})(self);
