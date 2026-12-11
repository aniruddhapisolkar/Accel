const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const width = 176,
  height = 68,
  hgap = 48,
  vgap = 42;
const nodeY = 20;

export function graphMarkup(
  project,
  state,
  { e, icon, ib, collapsed = false },
) {
  const lessons = project.curriculum.flatMap((m) => m.lessons);
  const hasNodes = project.graph.nodes.length > 0;
  return `<section class="graph-stage ${state.view === 'list' ? 'list-mode' : ''} ${hasNodes ? 'has-nodes' : ''}"><div class="graph-toolbar">${collapsed ? ib('panel', 'toggle-sidebar', 'Open sidebar') : ''}<span class="graph-stat" id="graph-stat"></span><span class="spacer"></span><div class="graph-search-controls"><input class="input" id="graph-search" type="search" aria-label="Search knowledge" placeholder="Search concepts…" value="${e(state.query)}"><select id="graph-lesson" aria-label="Filter by lesson"><option value="">All lessons</option>${lessons.map((l) => `<option value="${e(l.id)}" ${state.lesson === l.id ? 'selected' : ''}>${e(l.title)}</option>`).join('')}</select></div><div class="graph-zoom-group" id="graph-zoom-controls"><button class="icon-button" data-graph="zoom-out" title="Zoom out" aria-label="Zoom out">${icon('minus')}</button><span id="graph-zoom-level" class="small muted mono">100%</span><button class="icon-button" data-graph="zoom-in" title="Zoom in" aria-label="Zoom in">${icon('plus')}</button><button class="graph-fit-btn" data-graph="fit" title="Fit graph to view">${icon('fit')}<span>Fit</span></button></div><div class="row" style="gap:6px"><button class="graph-pill" id="graph-view-switch" data-graph="toggle-view">${icon(state.view === 'list' ? 'graph' : 'list')} ${state.view === 'list' ? 'Graph' : 'List'}</button>${hasNodes ? ib('trash', 'clear-graph', 'Clear knowledge map', {}, 'graph-clear-btn') : ''}</div></div><div class="graph-content"><div id="graph-body"></div><div id="graph-details"></div></div></section>`;
}

function layout(nodes, edges) {
  const positions = new Map();
  if (!nodes.length) return { positions, w: 1, h: 1 };
  if (!edges.length) {
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(nodes.length))));
    nodes.forEach((n, i) =>
      positions.set(n.id, {
        x: (i % cols) * (width + 36),
        y: Math.floor(i / cols) * (height + vgap),
      }),
    );
    return {
      positions,
      w: cols * (width + 36) - 36,
      h: Math.ceil(nodes.length / cols) * (height + vgap) - vgap,
    };
  }
  const ids = new Set(nodes.map((n) => n.id)),
    indegree = new Map(nodes.map((n) => [n.id, 0])),
    next = new Map(nodes.map((n) => [n.id, []])),
    rank = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) continue;
    indegree.set(e.to, indegree.get(e.to) + 1);
    next.get(e.from).push(e.to);
  }
  const queue = nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    for (const to of next.get(at)) {
      rank.set(to, Math.min(30, Math.max(rank.get(to), rank.get(at) + 1)));
      indegree.set(to, indegree.get(to) - 1);
      if (indegree.get(to) === 0) queue.push(to);
    }
  }
  const cols = new Map();
  for (const n of nodes) {
    const r = rank.get(n.id);
    if (!cols.has(r)) cols.set(r, []);
    cols.get(r).push(n);
  }
  const maxRows = Math.max(...[...cols.values()].map((col) => col.length)),
    maxCol = Math.max(...cols.keys());
  for (const [r, col] of cols) {
    const offset = ((maxRows - col.length) * (height + vgap)) / 2;
    col.forEach((n, i) =>
      positions.set(n.id, {
        x: r * (width + hgap),
        y: offset + i * (height + vgap),
      }),
    );
  }
  return {
    positions,
    w: maxCol * (width + hgap) + width,
    h: maxRows * (height + vgap) - vgap,
  };
}

function wrapTitle(title) {
  const words = title.trim().split(/\s+/);
  let first = '',
    second = '';
  for (const word of words) {
    if ((first + ' ' + word).trim().length <= 27 && !second)
      first = (first + ' ' + word).trim();
    else if ((second + ' ' + word).trim().length <= 27)
      second = (second + ' ' + word).trim();
    else
      return [
        first || word.slice(0, 25) + '…',
        (second || word).slice(0, 25) + '…',
      ];
  }
  return second ? [first, second] : [first || title.slice(0, 25) + '…'];
}

export function mountGraph(
  project,
  state,
  {
    e,
    icon,
    button,
    renderMath,
    onOpenLesson,
    onPracticeConcept,
    onDelete,
    nodeMastery = null,
    masteryLabel = null,
    hasProject = false,
    progress = {},
  },
) {
  const $ = (selector) => document.querySelector(selector);
  const body = $('#graph-body'),
    details = $('#graph-details'),
    search = $('#graph-search'),
    lesson = $('#graph-lesson');
  const fullNodes = project.graph.nodes,
    fullEdges = project.graph.edges;
  const allLessons = project.curriculum.flatMap((m) => m.lessons);
  const nodeFor = (id) => fullNodes.find((n) => n.id === id);
  const lessonFor = (id) => allLessons.find((l) => l.id === id);
  let currentLayout = null,
    svg = null,
    group = null;

  function filtered() {
    const query = state.query.trim().toLowerCase();
    const nodes = fullNodes.filter(
      (n) =>
        (!state.lesson || n.lessonId === state.lesson) &&
        (!query || `${n.title} ${n.statement}`.toLowerCase().includes(query)),
    );
    const ids = new Set(nodes.map((n) => n.id));
    return {
      nodes,
      edges: fullEdges.filter((x) => ids.has(x.from) && ids.has(x.to)),
    };
  }

  function updateTransform() {
    if (group)
      group.setAttribute(
        'transform',
        `translate(${state.x} ${state.y}) scale(${state.zoom})`,
      );
    $('#graph-zoom-level').textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function fit() {
    if (!svg || !currentLayout) return;
    const W = svg.clientWidth || 800,
      H = svg.clientHeight || 560,
      l = currentLayout,
      topPad = 58,
      bottomPad = 144,
      sidePad = 28,
      rightPad = state.selected ? Math.min(340, W * 0.35) : sidePad,
      availW = Math.max(200, W - sidePad - rightPad),
      availH = Math.max(160, H - topPad - bottomPad);
    state.zoom = clamp(Math.min(availW / l.w, availH / l.h), 0.04, 1.15);
    state.x = sidePad + (availW - l.w * state.zoom) / 2;
    state.y = topPad + (availH - l.h * state.zoom) / 2;
    state.fit = false;
    updateTransform();
  }

  function zoom(delta, px, py) {
    if (!svg) return;
    const old = state.zoom,
      next = clamp(old * delta, 0.03, 4);
    px ??= svg.clientWidth / 2;
    py ??= svg.clientHeight / 2;
    state.x = px - ((px - state.x) * next) / old;
    state.y = py - ((py - state.y) * next) / old;
    state.zoom = next;
    state.fit = false;
    updateTransform();
  }

  function setSelected(id) {
    state.selected = id;
    body
      .querySelectorAll('[data-node-id]')
      .forEach((el) =>
        el.classList.toggle('selected', el.dataset.nodeId === id),
      );
    updateDetails();
    if (id && svg && currentLayout?.positions.has(id)) {
      const p = currentLayout.positions.get(id);
      const W = svg.clientWidth || 0;
      const H = svg.clientHeight || 0;
      const detailEl = details.querySelector('.graph-detail');
      const rect = detailEl?.getBoundingClientRect();
      const svgRect = svg.getBoundingClientRect();
      if (W > 400 && H > 300 && rect && rect.width) {
        const cx = state.x + (p.x + width / 2) * state.zoom;
        const labelPad = 58 * state.zoom;
        const nodeLeft = cx - labelPad;
        const nodeRight = cx + labelPad;
        const nodeTop = state.y + p.y * state.zoom;
        const nodeBottom = state.y + (p.y + height) * state.zoom;
        const cardLeft = rect.left - svgRect.left - 16;
        const cardTop = rect.top - svgRect.top - 16;
        const dockTop = H - 150;
        if (nodeRight > cardLeft && nodeBottom > cardTop)
          state.x -= nodeRight - cardLeft;
        if (nodeLeft < 16) state.x += 16 - nodeLeft;
        if (nodeBottom > dockTop) state.y -= nodeBottom - dockTop;
        if (nodeTop < 56) state.y += 56 - nodeTop;
        state.fit = false;
        updateTransform();
      }
    }
  }

  function updateDetails() {
    const node = nodeFor(state.selected);
    if (!node) {
      details.innerHTML = '';
      return;
    }
    const sourceLesson = lessonFor(node.lessonId);
    const pre = fullEdges
      .filter((x) => x.to === node.id)
      .map((x) => nodeFor(x.from))
      .filter(Boolean);
    const children = fullEdges
      .filter((x) => x.from === node.id)
      .map((x) => nodeFor(x.to))
      .filter(Boolean);
    const links = (label, list) =>
      list.length
        ? `<div class="graph-detail-section"><span class="caps">${label}</span>${list.map((n) => `<button type="button" class="relationship" data-related="${e(n.id)}">${e(n.title)}</button>`).join('')}</div>`
        : '';
    const evCount = node.evidence?.length || node.sources?.length || 0;
    const evMeta = [
      evCount ? `${evCount} ${evCount === 1 ? 'exchange' : 'exchanges'}` : '',
      node.createdAt ? node.createdAt.slice(0, 10) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const labelFor =
      masteryLabel ||
      ((s) =>
        ({
          taught: 'Taught, not yet known cold',
          cold: 'Known cold',
          discriminated: 'Can tell cases apart',
          composed: 'Can use in a full chain',
        })[s] || 'Taught, not yet known cold');
    const mastery = nodeMastery
      ? nodeMastery(node.id, project.attempts || [])
      : { state: 'taught' };
    const masteryText = labelFor(mastery.state);
    const lastAttempt = [...(project.attempts || [])]
      .reverse()
      .find((a) => a.nodeId === node.id);
    const attemptLabel = {
      correct: 'right',
      partial: 'partly right',
      wrong: 'not yet',
      unknown: 'not answered yet',
    };
    const nodeAttempts = (project.attempts || []).filter(
      (a) => a.nodeId === node.id && a.confidence !== null && a.confidence !== undefined,
    );
    const sureWrong = nodeAttempts.filter(
      (a) => a.confidence >= 80 && (a.verdict === 'wrong' || a.verdict === 'partial'),
    ).length;
    const unsureRight = nodeAttempts.filter(
      (a) => a.confidence <= 40 && a.verdict === 'correct',
    ).length;
    const calibrationText = sureWrong
      ? `Often sure but wrong here (${sureWrong} ${sureWrong === 1 ? 'time' : 'times'})`
      : unsureRight
        ? `Often right but unsure here (${unsureRight} ${unsureRight === 1 ? 'time' : 'times'})`
        : '';
    const surfacesTried = [
      ...new Set(
        (project.attempts || [])
          .filter((a) => a.nodeId === node.id && a.surface)
          .map((a) => a.surface),
      ),
    ];
    const surfacesText = surfacesTried.length
      ? `Practised in: ${surfacesTried.map((s) => s.replace(/-/g, ' ')).join(', ')}`
      : '';
    const lastTry = lastAttempt
      ? `Last try: ${attemptLabel[lastAttempt.verdict] || lastAttempt.verdict}${
          lastAttempt.hintRung
            ? `, with hint level ${lastAttempt.hintRung}`
            : ', no hint'
        }`
      : '';
    const canPractice = Boolean(onPracticeConcept || (sourceLesson && onOpenLesson));
    details.innerHTML = `<aside class="graph-detail"><div class="graph-detail-head between"><span class="caps">Concept</span><button class="icon-button" id="graph-close-detail" aria-label="Close concept">${icon('close')}</button></div><div class="graph-detail-body"><h3>${e(node.title)}</h3><div class="graph-detail-statement markdown">${renderMath ? renderMath(node.statement, false) : `<p>${e(node.statement)}</p>`}</div>${evMeta ? `<div class="small muted" style="margin-bottom:10px">${e(evMeta)}</div>` : ''}<div class="small" style="margin-bottom:10px">${e(masteryText)}</div>${calibrationText ? `<div class="small muted" style="margin-bottom:10px">${e(calibrationText)}</div>` : ''}${surfacesText ? `<div class="small muted" style="margin-bottom:10px">${e(surfacesText)}</div>` : ''}${lastTry ? `<div class="small muted" style="margin-bottom:10px">${e(lastTry)}</div>` : ''}${sourceLesson ? `<div class="graph-detail-section"><span class="caps">Lesson</span><button type="button" class="relationship" id="graph-open-lesson">${e(sourceLesson.title)}</button></div>` : ''}${links('Premises', pre)}${links('Leads to', children)}</div><div class="graph-detail-footer">${canPractice ? `<button type="button" class="button minor" id="graph-practice-lesson">${icon('dumbbell')} Practice</button>` : ''}<button type="button" class="button minor ghost danger-text" id="graph-delete-node">${icon('trash')} ${sourceLesson && onOpenLesson ? 'Delete' : 'Delete concept'}</button></div></aside>`;
    $('#graph-close-detail').onclick = () => setSelected(null);
    $('#graph-delete-node').onclick = () => onDelete(node.id);
    if (sourceLesson && onOpenLesson) {
      $('#graph-open-lesson').onclick = () =>
        onOpenLesson(sourceLesson.id, 'learn');
    }
    if (canPractice) {
      $('#graph-practice-lesson').onclick = () =>
        onPracticeConcept
          ? onPracticeConcept(node)
          : onOpenLesson(sourceLesson.id, 'practice');
    }
    details.querySelectorAll('[data-related]').forEach(
      (b) =>
        (b.onclick = () => {
          const target = nodeFor(b.dataset.related);
          if (!target) return;
          if (!filtered().nodes.some((n) => n.id === target.id)) {
            state.query = '';
            state.lesson = '';
            search.value = '';
            lesson.value = '';
            state.fit = true;
            draw();
          }
          setSelected(target.id);
          if (svg && currentLayout.positions.has(target.id)) {
            const p = currentLayout.positions.get(target.id);
            const W = svg.clientWidth || 800,
              H = svg.clientHeight || 560;
            state.x = (W - 320) / 2 - (p.x + width / 2) * state.zoom;
            state.y = (H - 120) / 2 - (p.y + nodeY) * state.zoom;
            updateTransform();
          }
        }),
    );
  }

  function emptyAction() {
    if (fullNodes.length) return '';
    const allLessons = project.curriculum.flatMap((m) => m.lessons);
    if (allLessons.length) {
      const next =
        allLessons.find((l) => progress[l.id] !== 'complete') || allLessons[0];
      return `<div class="graph-empty-actions">${button(`Continue: ${next.title}`, 'lesson', { i: 'arrow', style: 'minor', data: { 'data-id': next.id } })}</div>`;
    }
    if (hasProject) {
      return `<div class="graph-empty-actions">${button('Build curriculum', 'go', { i: 'book', style: 'minor', data: { 'data-view': 'curriculum' } })}</div>`;
    }
    return '';
  }

  function draw() {
    const { nodes, edges } = filtered();
    const stage = $('.graph-stage');
    stage.classList.toggle('list-mode', state.view === 'list');
    stage
      .closest('.home-workspace')
      ?.classList.toggle('chains-open', state.view === 'list');
    $('#graph-stat').textContent =
      `${nodes.length} ${nodes.length === 1 ? 'concept' : 'concepts'} · ${edges.length} ${edges.length === 1 ? 'connection' : 'connections'}${nodes.length !== fullNodes.length ? ` (of ${fullNodes.length} concepts)` : ''}`;
    $('#graph-view-switch').innerHTML =
      `${icon(state.view === 'list' ? 'graph' : 'list')} ${state.view === 'list' ? 'Graph' : 'List'}`;
    $('#graph-zoom-controls').style.display =
      state.view === 'list' ? 'none' : 'flex';
    if (state.view === 'list') {
      svg = null;
      group = null;
      body.innerHTML = `<div class="chains-table"><div class="chain-table-head"><span>Concept</span><span>Links</span><span>State</span><span>Created</span></div>${nodes.length ? nodes.map((n) => `<button class="chain-table-row ${state.selected === n.id ? 'selected' : ''}" data-node-id="${e(n.id)}"><div><strong>${e(n.title)}</strong><small>${renderMath ? renderMath(n.statement, true) : e(n.statement)}</small></div><span>${fullEdges.filter((x) => x.from === n.id || x.to === n.id).length}</span><span>${e((() => { const s = nodeMastery ? nodeMastery(n.id, project.attempts || []).state : 'taught'; return { taught: 'Taught', cold: 'Known cold', discriminated: 'Tells apart', composed: 'Full chain' }[s] || 'Taught'; })())}</span><span>${e(n.createdAt?.slice(0, 10) || '—')}</span></button>`).join('') : '<div class="chain-table-empty">No matching concepts.</div>'}</div>`;
      body
        .querySelectorAll('[data-node-id]')
        .forEach((b) => (b.onclick = () => setSelected(b.dataset.nodeId)));
      updateDetails();
      return;
    }
    if (!nodes.length) {
      svg = null;
      group = null;
      body.innerHTML = `<div class="graph-empty">${icon('graph')}<h2>${fullNodes.length ? 'No matching concepts' : 'Knowledge map'}</h2><p>${fullNodes.length ? 'Try a different search or lesson filter.' : 'Concepts you master appear here as a connected map.'}</p>${fullNodes.length ? '' : '<span>Ask a question below, or attach study files with the paperclip.</span>'}${emptyAction()}</div>`;
      updateDetails();
      return;
    }
    currentLayout = layout(nodes, edges);
    const pos = currentLayout.positions;
    body.innerHTML = `<svg class="graph-canvas" id="graph-canvas" role="group" aria-label="Interactive knowledge map"><defs><marker id="graph-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3" orient="auto" markerUnits="strokeWidth"><path d="M0 0L6 3L0 6" class="graph-arrow"/></marker></defs><g id="graph-world">${edges
      .map((edge, idx) => {
        const a = pos.get(edge.from),
          b = pos.get(edge.to),
          x = a.x + width / 2,
          y = a.y + nodeY,
          x2 = b.x + width / 2,
          y2 = b.y + nodeY,
          dx = x2 - x,
          dy = y2 - y,
          length = Math.hypot(dx, dy) || 1,
          ux = dx / length,
          uy = dy / length,
          sx = x + ux * 5,
          sy = y + uy * 5,
          ex = x2 - ux * 7,
          ey = y2 - uy * 7;
        if (Math.abs(dx) > width + hgap + 10 && Math.abs(dy) < 28) {
          const bend = (idx % 2 === 0 ? -1 : 1) * 44;
          const cx = (sx + ex) / 2,
            cy = (sy + ey) / 2 + bend;
          return `<path class="graph-edge" d="M${sx} ${sy} Q${cx} ${cy} ${ex} ${ey}" marker-end="url(#graph-arrow)"/>`;
        }
        return `<path class="graph-edge" d="M${sx} ${sy} L${ex} ${ey}" marker-end="url(#graph-arrow)"/>`;
      })
      .join('')}${nodes
      .map((n) => {
        const p = pos.get(n.id),
          lines = wrapTitle(n.title);
        return `<g class="graph-node ${state.selected === n.id ? 'selected' : ''}" data-node-id="${e(n.id)}" transform="translate(${p.x} ${p.y})" tabindex="0" role="button" aria-label="${e(n.title)}"><title>${e(n.title)}</title><rect class="graph-hit" width="${width}" height="${height}"/><circle class="graph-dot" cx="${width / 2}" cy="${nodeY}" r="4"/><text x="${width / 2}" y="${nodeY + 18}" text-anchor="middle">${lines.map((line, i) => `<tspan x="${width / 2}" dy="${i ? 14 : 0}">${e(line)}</tspan>`).join('')}</text></g>`;
      })
      .join('')}</g></svg>`;
    svg = $('#graph-canvas');
    group = $('#graph-world');
    if (state.fit) fit();
    else updateTransform();
    svg.querySelectorAll('[data-node-id]').forEach((el) => {
      el.onclick = () => setSelected(el.dataset.nodeId);
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setSelected(el.dataset.nodeId);
        }
      });
    });
    let drag = null;
    svg.addEventListener('pointerdown', (event) => {
      if (event.target.closest('[data-node-id]') || event.button !== 0) return;
      drag = { x: event.clientX, y: event.clientY, ox: state.x, oy: state.y };
      svg.setPointerCapture(event.pointerId);
      svg.classList.add('dragging');
    });
    svg.addEventListener('pointermove', (event) => {
      if (drag) {
        state.x = drag.ox + event.clientX - drag.x;
        state.y = drag.oy + event.clientY - drag.y;
        state.fit = false;
        updateTransform();
      }
    });
    const end = () => {
      drag = null;
      svg.classList.remove('dragging');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const rect = svg.getBoundingClientRect();
        zoom(
          Math.exp(-event.deltaY * 0.0014),
          event.clientX - rect.left,
          event.clientY - rect.top,
        );
      },
      { passive: false },
    );
    updateDetails();
  }

  search.addEventListener('input', () => {
    state.query = search.value;
    state.fit = true;
    draw();
  });
  lesson.addEventListener('change', () => {
    state.lesson = lesson.value;
    state.fit = true;
    draw();
  });
  document.querySelectorAll('[data-graph]').forEach((b) =>
    b.addEventListener('click', () => {
      switch (b.dataset.graph) {
        case 'zoom-out':
          zoom(1 / 1.25);
          break;
        case 'zoom-in':
          zoom(1.25);
          break;
        case 'fit':
          fit();
          break;
        case 'toggle-view':
          state.view = state.view === 'graph' ? 'list' : 'graph';
          state.fit = true;
          draw();
          break;
      }
    }),
  );
  draw();
}
