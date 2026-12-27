/**
 * visualization.js
 * Pure rendering module for:
 * 1. Interactive SVG circular dining table (philosophers, animated forks, ownership lines)
 * 2. Live offline SVG bar charts (Meals Completed & Waiting Time per philosopher)
 * 3. Compact Wait-For Graph (WFG) SVG for visualizing dependencies & deadlock cycles
 *
 * Strictly separated from simulation and algorithm logic.
 */

import { PHILOSOPHER_STATES, STATE_META } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
    }
    return el;
}

/**
 * Computes evenly spaced circular coordinates for N philosophers and N forks.
 * Works cleanly for every N from 2 to 10 without label overlap.
 */
function computeTableGeometry(n) {
    const cx = 280;
    const cy = 280;
    const tableRadius = n >= 9 ? 112 : 122;
    const forkRestRadius = n >= 9 ? 136 : 146;
    const philosopherRadius = n >= 9 ? 210 : 206;
    const nodeRadius = n <= 6 ? 34 : n <= 8 ? 29 : 25;

    const philosophers = [];
    const forks = [];

    for (let i = 0; i < n; i++) {
        const pAngle = -Math.PI / 2 + (2 * Math.PI * i) / n;
        philosophers.push({
            id: i,
            angle: pAngle,
            x: cx + philosopherRadius * Math.cos(pAngle),
            y: cy + philosopherRadius * Math.sin(pAngle)
        });

        // Fork i sits between P(i-1) and P(i), immediately left (CCW) of Pi
        const fAngle = -Math.PI / 2 + (2 * Math.PI * (i - 0.5)) / n;
        forks.push({
            id: i,
            angle: fAngle,
            restX: cx + forkRestRadius * Math.cos(fAngle),
            restY: cy + forkRestRadius * Math.sin(fAngle)
        });
    }

    return { cx, cy, tableRadius, forkRestRadius, philosopherRadius, nodeRadius, philosophers, forks };
}

/**
 * Main interactive SVG dining table renderer.
 * Builds SVG groups once per philosopher count and updates attributes smoothly
 * so CSS transitions animate fork pickup/release and philosopher state changes.
 */
export class TableVisualizer {
    constructor(containerEl, { onSelectPhilosopher, onSelectFork } = {}) {
        this.containerEl = containerEl;
        this.onSelectPhilosopher = onSelectPhilosopher || (() => {});
        this.onSelectFork = onSelectFork || (() => {});
        this.builtCount = null;
        this.geometry = null;
        this.svg = null;
        this.elements = {
            philosophers: new Map(),
            forks: new Map(),
            linksLayer: null,
            tableTitle: null,
            tableSubtitle: null,
            tableStatusPill: null,
            tableStatusText: null
        };
    }

    _buildScene(n) {
        this.containerEl.innerHTML = '';
        this.builtCount = n;
        this.geometry = computeTableGeometry(n);
        this.elements.philosophers.clear();
        this.elements.forks.clear();

        const { cx, cy, tableRadius, nodeRadius, philosophers, forks } = this.geometry;

        const svg = createSvgEl('svg', {
            viewBox: '0 0 560 560',
            class: 'dining-table-svg',
            role: 'img',
            'aria-label': `Circular dining table with ${n} philosophers and ${n} forks`
        });

        // Subtle drop-shadow definition for table and nodes
        const defs = createSvgEl('defs');
        const filter = createSvgEl('filter', { id: 'softShadow', x: '-20%', y: '-20%', width: '140%', height: '140%' });
        filter.appendChild(createSvgEl('feDropShadow', {
            dx: '0',
            dy: '3',
            stdDeviation: '4',
            'flood-color': '#0f172a',
            'flood-opacity': '0.10'
        }));
        defs.appendChild(filter);
        svg.appendChild(defs);

        // Outer subtle seating orbit ring
        svg.appendChild(createSvgEl('circle', {
            cx,
            cy,
            r: this.geometry.philosopherRadius,
            class: 'seating-orbit'
        }));

        // Central dining table
        const tableGroup = createSvgEl('g', { class: 'table-surface-group' });
        tableGroup.appendChild(createSvgEl('circle', {
            cx,
            cy,
            r: tableRadius,
            class: 'table-surface',
            filter: 'url(#softShadow)'
        }));
        tableGroup.appendChild(createSvgEl('circle', {
            cx,
            cy,
            r: tableRadius - 10,
            class: 'table-inner-rim'
        }));

        // Table center labels
        const tableTitle = createSvgEl('text', {
            x: cx,
            y: cy - 18,
            class: 'table-center-title'
        });
        tableTitle.textContent = 'DINING TABLE';

        const tableSubtitle = createSvgEl('text', {
            x: cx,
            y: cy + 2,
            class: 'table-center-subtitle'
        });
        tableSubtitle.textContent = `${n} Philosophers • ${n} Forks`;

        const pillBg = createSvgEl('rect', {
            x: cx - 68,
            y: cy + 16,
            width: 136,
            height: 24,
            rx: 12,
            class: 'table-status-pill'
        });
        const pillText = createSvgEl('text', {
            x: cx,
            y: cy + 32,
            class: 'table-status-text'
        });
        pillText.textContent = 'Ready • t = 0';

        tableGroup.appendChild(tableTitle);
        tableGroup.appendChild(tableSubtitle);
        tableGroup.appendChild(pillBg);
        tableGroup.appendChild(pillText);
        svg.appendChild(tableGroup);

        this.elements.tableTitle = tableTitle;
        this.elements.tableSubtitle = tableSubtitle;
        this.elements.tableStatusPill = pillBg;
        this.elements.tableStatusText = pillText;

        // Dynamic connector layer (ownership + request lines)
        const linksLayer = createSvgEl('g', { class: 'links-layer' });
        svg.appendChild(linksLayer);
        this.elements.linksLayer = linksLayer;

        // Forks layer
        const forksLayer = createSvgEl('g', { class: 'forks-layer' });
        for (const fg of forks) {
            const g = createSvgEl('g', {
                class: 'fork-node fork-available',
                transform: `translate(${fg.restX.toFixed(1)}, ${fg.restY.toFixed(1)})`,
                tabindex: '0',
                role: 'button',
                'aria-label': `Fork F${fg.id}`
            });

            const halo = createSvgEl('circle', { cx: 0, cy: 0, r: 19, class: 'fork-halo' });
            const badge = createSvgEl('circle', { cx: 0, cy: 0, r: 14, class: 'fork-circle' });

            // Clean minimalist fork icon drawn in SVG
            const forkIcon = createSvgEl('path', {
                d: 'M-3,-6 L-3,-1 M0,-6 L0,-1 M3,-6 L3,-1 M-3,-1 C-3,2 3,2 3,-1 M0,1 L0,7',
                class: 'fork-prong-icon'
            });

            const labelBg = createSvgEl('rect', {
                x: -17,
                y: 16,
                width: 34,
                height: 15,
                rx: 7,
                class: 'fork-label-bg'
            });
            const label = createSvgEl('text', {
                x: 0,
                y: 26.5,
                class: 'fork-label-text'
            });
            label.textContent = `F${fg.id}`;

            g.appendChild(halo);
            g.appendChild(badge);
            g.appendChild(forkIcon);
            g.appendChild(labelBg);
            g.appendChild(label);

            g.addEventListener('click', () => this.onSelectFork(fg.id));
            g.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.onSelectFork(fg.id);
                }
            });

            forksLayer.appendChild(g);
            this.elements.forks.set(fg.id, { g, label, badge });
        }
        svg.appendChild(forksLayer);

        // Philosophers layer
        const philLayer = createSvgEl('g', { class: 'philosophers-layer' });
        for (const pg of philosophers) {
            const g = createSvgEl('g', {
                class: 'philosopher-node state-THINKING',
                transform: `translate(${pg.x.toFixed(1)}, ${pg.y.toFixed(1)})`,
                tabindex: '0',
                role: 'button',
                'aria-label': `Philosopher P${pg.id}`
            });

            const activeRing = createSvgEl('circle', {
                cx: 0,
                cy: 0,
                r: nodeRadius + 8,
                class: 'philosopher-active-ring'
            });

            const selectRing = createSvgEl('circle', {
                cx: 0,
                cy: 0,
                r: nodeRadius + 4,
                class: 'philosopher-select-ring'
            });

            const body = createSvgEl('circle', {
                cx: 0,
                cy: 0,
                r: nodeRadius,
                class: 'philosopher-body',
                filter: 'url(#softShadow)'
            });

            const idText = createSvgEl('text', {
                x: 0,
                y: -4,
                class: 'philosopher-id-text'
            });
            idText.textContent = `P${pg.id}`;

            const stateText = createSvgEl('text', {
                x: 0,
                y: 12,
                class: 'philosopher-state-text'
            });
            stateText.textContent = '○ Think';

            // Meal count badge
            const mealPill = createSvgEl('rect', {
                x: nodeRadius - 14,
                y: -nodeRadius - 4,
                width: 26,
                height: 17,
                rx: 8,
                class: 'meal-pill-bg'
            });
            const mealText = createSvgEl('text', {
                x: nodeRadius - 1,
                y: -nodeRadius + 8,
                class: 'meal-pill-text'
            });
            mealText.textContent = '0';

            // Starvation / Deadlock alert badge (hidden unless active)
            const alertPill = createSvgEl('rect', {
                x: -nodeRadius - 10,
                y: -nodeRadius - 4,
                width: 24,
                height: 17,
                rx: 8,
                class: 'alert-badge-bg hidden-svg'
            });
            const alertText = createSvgEl('text', {
                x: -nodeRadius + 2,
                y: -nodeRadius + 8,
                class: 'alert-badge-text hidden-svg'
            });
            alertText.textContent = '!';

            // Held forks mini pill below node
            const heldBg = createSvgEl('rect', {
                x: -28,
                y: nodeRadius + 5,
                width: 56,
                height: 16,
                rx: 8,
                class: 'held-forks-bg hidden-svg'
            });
            const heldText = createSvgEl('text', {
                x: 0,
                y: nodeRadius + 16,
                class: 'held-forks-text hidden-svg'
            });

            g.appendChild(activeRing);
            g.appendChild(selectRing);
            g.appendChild(body);
            g.appendChild(idText);
            g.appendChild(stateText);
            g.appendChild(mealPill);
            g.appendChild(mealText);
            g.appendChild(alertPill);
            g.appendChild(alertText);
            g.appendChild(heldBg);
            g.appendChild(heldText);

            g.addEventListener('click', () => this.onSelectPhilosopher(pg.id));
            g.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.onSelectPhilosopher(pg.id);
                }
            });

            philLayer.appendChild(g);
            this.elements.philosophers.set(pg.id, {
                g,
                stateText,
                mealText,
                alertPill,
                alertText,
                heldBg,
                heldText
            });
        }
        svg.appendChild(philLayer);

        this.containerEl.appendChild(svg);
        this.svg = svg;
    }

    render(snapshot, { selectedPhilosopherId = null, selectedForkId = null } = {}) {
        const n = snapshot.philosopherCount;
        if (this.builtCount !== n) {
            this._buildScene(n);
        }

        const { philosophers: pGeoms, forks: fGeoms } = this.geometry;

        // Update center table labels
        this.elements.tableTitle.textContent = snapshot.algorithm.shortName.toUpperCase();
        this.elements.tableSubtitle.textContent = `${n} Philosophers • ${n} Forks`;

        let pillLabel = `t = ${snapshot.simTime} • ${snapshot.statistics.eatingCount} Eating`;
        this.elements.tableStatusPill.setAttribute('class', 'table-status-pill');
        if (snapshot.deadlock.detected) {
            pillLabel = `DEADLOCK at t = ${snapshot.simTime}`;
            this.elements.tableStatusPill.setAttribute('class', 'table-status-pill pill-deadlock');
        } else if (snapshot.status === 'READY') {
            pillLabel = 'Ready • t = 0';
        } else if (snapshot.status === 'PAUSED') {
            pillLabel = `Paused • t = ${snapshot.simTime}`;
        }
        this.elements.tableStatusText.textContent = pillLabel;

        // Redraw live connection lines (held & requested)
        const linksLayer = this.elements.linksLayer;
        linksLayer.innerHTML = '';

        // Update forks (smoothly animate toward owner when held)
        for (const f of snapshot.forks) {
            const fg = fGeoms[f.id];
            const el = this.elements.forks.get(f.id);
            const isDeadlockFork = snapshot.deadlock.involvedForks.includes(f.id);
            const isRequested = f.requestedBy.length > 0;
            const isSelected = selectedForkId === f.id;

            let targetX = fg.restX;
            let targetY = fg.restY;

            if (f.owner !== null) {
                const pg = pGeoms[f.owner];
                // Move 44% toward the owner philosopher so fork pickup is unmistakably visible
                targetX = fg.restX + (pg.x - fg.restX) * 0.44;
                targetY = fg.restY + (pg.y - fg.restY) * 0.44;

                linksLayer.appendChild(createSvgEl('line', {
                    x1: targetX.toFixed(1),
                    y1: targetY.toFixed(1),
                    x2: pg.x.toFixed(1),
                    y2: pg.y.toFixed(1),
                    class: isDeadlockFork ? 'link-held link-deadlock' : 'link-held'
                }));
            }

            // Requested dashed lines from waiting philosophers
            for (const reqPid of f.requestedBy) {
                const reqGeom = pGeoms[reqPid];
                if (!reqGeom) continue;
                const isDeadlockEdge =
                    snapshot.deadlock.detected &&
                    snapshot.deadlock.involvedPhilosophers.includes(reqPid) &&
                    isDeadlockFork;

                linksLayer.appendChild(createSvgEl('line', {
                    x1: reqGeom.x.toFixed(1),
                    y1: reqGeom.y.toFixed(1),
                    x2: targetX.toFixed(1),
                    y2: targetY.toFixed(1),
                    class: isDeadlockEdge ? 'link-request link-deadlock' : 'link-request'
                }));
            }

            const forkClasses = ['fork-node'];
            if (isDeadlockFork) forkClasses.push('fork-deadlock');
            else if (!f.isAvailable) forkClasses.push('fork-occupied');
            else forkClasses.push('fork-available');
            if (isRequested && !isDeadlockFork) forkClasses.push('fork-requested');
            if (isSelected) forkClasses.push('fork-selected');

            el.g.setAttribute('class', forkClasses.join(' '));
            el.g.setAttribute('transform', `translate(${targetX.toFixed(1)}, ${targetY.toFixed(1)})`);
            el.label.textContent = f.owner !== null ? `F${f.id}·P${f.owner}` : `F${f.id}`;
            el.g.setAttribute(
                'aria-label',
                `Fork F${f.id}, ${f.owner !== null ? `held by P${f.owner}` : 'available'}`
            );
        }

        // Update philosophers
        const shortStateNames = {
            [PHILOSOPHER_STATES.THINKING]: 'Think',
            [PHILOSOPHER_STATES.HUNGRY]: 'Hungry',
            [PHILOSOPHER_STATES.WAITING]: 'Wait',
            [PHILOSOPHER_STATES.EATING]: 'Eat',
            [PHILOSOPHER_STATES.BLOCKED]: 'Block'
        };

        for (const p of snapshot.philosophers) {
            const el = this.elements.philosophers.get(p.id);
            const meta = STATE_META[p.state];
            const isActive = snapshot.activePhilosopherId === p.id;
            const isSelected = selectedPhilosopherId === p.id;

            const classes = ['philosopher-node', `state-${p.state}`];
            if (isActive) classes.push('is-active');
            if (isSelected) classes.push('is-selected');
            if (p.inDeadlock) classes.push('is-deadlock');
            if (p.starving && !p.inDeadlock) classes.push('is-starving');

            el.g.setAttribute('class', classes.join(' '));
            el.stateText.textContent = `${meta.symbol} ${shortStateNames[p.state]}`;
            el.mealText.textContent = String(p.mealsCompleted);
            el.g.setAttribute(
                'aria-label',
                `Philosopher P${p.id}, state ${meta.label}, ${p.mealsCompleted} meals completed`
            );

            // Deadlock or Starvation badge
            if (p.inDeadlock) {
                el.alertPill.setAttribute('class', 'alert-badge-bg badge-deadlock');
                el.alertText.setAttribute('class', 'alert-badge-text');
                el.alertText.textContent = 'DL';
            } else if (p.starving) {
                el.alertPill.setAttribute('class', 'alert-badge-bg badge-starve');
                el.alertText.setAttribute('class', 'alert-badge-text');
                el.alertText.textContent = 'ST';
            } else {
                el.alertPill.setAttribute('class', 'alert-badge-bg hidden-svg');
                el.alertText.setAttribute('class', 'alert-badge-text hidden-svg');
            }

            // Held forks mini pill
            if (p.heldForks.length > 0) {
                el.heldBg.setAttribute('class', 'held-forks-bg');
                el.heldText.setAttribute('class', 'held-forks-text');
                el.heldText.textContent = p.heldForks.map((fid) => `F${fid}`).join(' + ');
            } else {
                el.heldBg.setAttribute('class', 'held-forks-bg hidden-svg');
                el.heldText.setAttribute('class', 'held-forks-text hidden-svg');
            }
        }
    }
}

/**
 * Renders a crisp, accessible, zero-dependency inline SVG bar chart.
 * Handles zero values cleanly and scales automatically for 2..10 philosophers.
 */
export function renderBarChart(
    containerEl,
    { data, unit = '', barColor = '#2563eb', highlightColor = '#ea580c', emptyText = 'No data yet' }
) {
    containerEl.innerHTML = '';
    if (!data || data.length === 0) {
        containerEl.innerHTML = `<p class="empty-state">${emptyText}</p>`;
        return;
    }

    const width = 420;
    const height = 185;
    const pad = { top: 20, right: 16, bottom: 32, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxVal = Math.max(1, ...data.map((d) => d.value));
    const slotW = plotW / data.length;
    const barW = Math.min(36, Math.max(14, slotW * 0.58));

    const svg = createSvgEl('svg', {
        viewBox: `0 0 ${width} ${height}`,
        class: 'chart-svg',
        role: 'img'
    });

    // Horizontal grid lines (0%, 50%, 100%)
    const uniqueTicks = [...new Set([0, Math.round(maxVal / 2), maxVal])];
    for (const tv of uniqueTicks) {
        const y = pad.top + plotH - (tv / maxVal) * plotH;
        svg.appendChild(createSvgEl('line', {
            x1: pad.left,
            y1: y.toFixed(1),
            x2: width - pad.right,
            y2: y.toFixed(1),
            class: 'chart-grid-line'
        }));
        const lbl = createSvgEl('text', {
            x: pad.left - 8,
            y: (y + 3.5).toFixed(1),
            class: 'chart-axis-text',
            'text-anchor': 'end'
        });
        lbl.textContent = String(tv);
        svg.appendChild(lbl);
    }

    // Bars
    data.forEach((d, idx) => {
        const cx = pad.left + idx * slotW + slotW / 2;
        const barH = d.value > 0 ? Math.max(3, (d.value / maxVal) * plotH) : 2;
        const x = cx - barW / 2;
        const y = pad.top + plotH - barH;

        svg.appendChild(createSvgEl('rect', {
            x: x.toFixed(1),
            y: y.toFixed(1),
            width: barW.toFixed(1),
            height: barH.toFixed(1),
            rx: 4,
            fill: d.highlight ? highlightColor : d.value === 0 ? '#cbd5e1' : barColor,
            class: 'chart-bar'
        }));

        const valLabel = createSvgEl('text', {
            x: cx.toFixed(1),
            y: (y - 5).toFixed(1),
            class: 'chart-value-text',
            'text-anchor': 'middle'
        });
        valLabel.textContent = `${d.value}${unit}`;
        svg.appendChild(valLabel);

        const xLabel = createSvgEl('text', {
            x: cx.toFixed(1),
            y: height - 10,
            class: 'chart-axis-text',
            'text-anchor': 'middle'
        });
        xLabel.textContent = d.label;
        svg.appendChild(xLabel);
    });

    containerEl.appendChild(svg);
}

/**
 * Renders a compact Wait-For Graph (WFG) SVG showing philosophers as nodes
 * and waiting dependencies as directed arrows (red if part of a deadlock cycle).
 */
export function renderWaitForGraph(containerEl, deadlockReport) {
    containerEl.innerHTML = '';
    const { nodes, edges } = deadlockReport.graph;
    if (!nodes || nodes.length === 0) return;

    const size = 240;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 82;

    const svg = createSvgEl('svg', {
        viewBox: `0 0 ${size} ${size}`,
        class: 'wfg-svg',
        role: 'img',
        'aria-label': 'Wait-For Dependency Graph'
    });

    const defs = createSvgEl('defs');
    const makeMarker = (id, color) => {
        const m = createSvgEl('marker', {
            id,
            viewBox: '0 0 10 10',
            refX: '8',
            refY: '5',
            markerWidth: '6',
            markerHeight: '6',
            orient: 'auto-start-reverse'
        });
        m.appendChild(createSvgEl('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: color }));
        return m;
    };
    defs.appendChild(makeMarker('wfgArrowNormal', '#ca8a04'));
    defs.appendChild(makeMarker('wfgArrowDeadlock', '#dc2626'));
    svg.appendChild(defs);

    const coords = new Map();
    nodes.forEach((id, idx) => {
        const angle = -Math.PI / 2 + (2 * Math.PI * idx) / nodes.length;
        coords.set(id, {
            x: cx + radius * Math.cos(angle),
            y: cy + radius * Math.sin(angle)
        });
    });

    // Directed wait edges
    for (const edge of edges) {
        const from = coords.get(edge.from);
        const to = coords.get(edge.to);
        if (!from || !to) continue;

        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dist = Math.hypot(dx, dy) || 1;
        const padNode = 19;
        const x1 = from.x + (dx / dist) * padNode;
        const y1 = from.y + (dy / dist) * padNode;
        const x2 = to.x - (dx / dist) * (padNode + 3);
        const y2 = to.y - (dy / dist) * (padNode + 3);

        const inCycle =
            deadlockReport.detected &&
            deadlockReport.cycleEdges.some((ce) => ce.from === edge.from && ce.to === edge.to);

        svg.appendChild(createSvgEl('line', {
            x1: x1.toFixed(1),
            y1: y1.toFixed(1),
            x2: x2.toFixed(1),
            y2: y2.toFixed(1),
            stroke: inCycle ? '#dc2626' : '#ca8a04',
            'stroke-width': inCycle ? '2.5' : '1.8',
            'marker-end': inCycle ? 'url(#wfgArrowDeadlock)' : 'url(#wfgArrowNormal)'
        }));
    }

    // Nodes
    for (const id of nodes) {
        const pos = coords.get(id);
        const inCycle = deadlockReport.involvedPhilosophers.includes(id);

        svg.appendChild(createSvgEl('circle', {
            cx: pos.x.toFixed(1),
            cy: pos.y.toFixed(1),
            r: 15,
            fill: inCycle ? '#fef2f2' : '#f8fafc',
            stroke: inCycle ? '#dc2626' : '#64748b',
            'stroke-width': inCycle ? '2.4' : '1.5'
        }));

        const txt = createSvgEl('text', {
            x: pos.x.toFixed(1),
            y: (pos.y + 4).toFixed(1),
            'text-anchor': 'middle',
            class: inCycle ? 'wfg-node-text wfg-node-deadlock' : 'wfg-node-text'
        });
        txt.textContent = `P${id}`;
        svg.appendChild(txt);
    }

    if (edges.length === 0) {
        const note = createSvgEl('text', {
            x: cx,
            y: cy + 4,
            'text-anchor': 'middle',
            class: 'wfg-empty-text'
        });
        note.textContent = 'No Wait Edges';
        svg.appendChild(note);
    }

    containerEl.appendChild(svg);
}