/**
 * app.js
 * Application entry point and UI controller.
 * Connects DOM controls, top-level view tabs, inspector tabs, live statistics,
 * execution log filters, deadlock/starvation alerts, and real algorithm
 * comparison to SimulationEngine.
 */

import {
    ALGORITHMS,
    CONFIG_LIMITS,
    SIM_MODES,
    SIM_STATUS,
    STATE_META
} from './state.js';
import { ALGORITHM_LIST } from './algorithms.js';
import { SimulationEngine } from './simulation.js';
import { TableVisualizer, renderBarChart, renderWaitForGraph } from './visualization.js';
import { clearComparisonRuns, loadComparisonRuns, saveComparisonRun } from './storage.js';

class SimulatorApp {
    constructor() {
        this.engine = new SimulationEngine({
            philosopherCount: CONFIG_LIMITS.DEFAULT_PHILOSOPHERS,
            algorithmId: ALGORITHMS.NAIVE,
            mode: SIM_MODES.DETERMINISTIC,
            speed: 'normal',
            stopCondition: 'meals:15',
            starvationThreshold: CONFIG_LIMITS.DEFAULT_STARVATION_THRESHOLD
        });

        this.selectedPhilosopherId = 0;
        this.selectedForkId = null;
        this.activeInspectorTab = 'philosopher';
        this.logPhilosopherFilter = 'all';
        this.logTypeFilter = 'all';
        this.comparisonRuns = loadComparisonRuns();
        this.latestSnapshot = null;

        this.dom = this._cacheDom();
        this.visualizer = new TableVisualizer(this.dom.tableContainer, {
            onSelectPhilosopher: (pid) => this._selectPhilosopher(pid),
            onSelectFork: (fid) => this._selectFork(fid)
        });

        this._populateStaticSelectors();
        this._bindEvents();

        this.engine.subscribe((snapshot) => this._onStateUpdate(snapshot));
        this._onStateUpdate(this.engine.getSnapshot());
        this._renderComparisonTable();
    }

    _cacheDom() {
        const $ = (id) => document.getElementById(id);
        return {
            navStatusBadge: $('navStatusBadge'),
            navClock: $('navClock'),
            viewTabBtns: document.querySelectorAll('.view-tab-btn'),
            viewPanels: document.querySelectorAll('.view-panel'),
            tableContainer: $('tableContainer'),
            feedbackToast: $('feedbackToast'),

            // Controls
            algorithmSelect: $('algorithmSelect'),
            modeSelect: $('modeSelect'),
            philosopherCountInput: $('philosopherCountInput'),
            philosopherCountValue: $('philosopherCountValue'),
            speedSelect: $('speedSelect'),
            stopConditionSelect: $('stopConditionSelect'),
            starvationThresholdInput: $('starvationThresholdInput'),
            starvationThresholdValue: $('starvationThresholdValue'),
            configHelperText: $('configHelperText'),

            btnStart: $('btnStart'),
            btnPause: $('btnPause'),
            btnResume: $('btnResume'),
            btnStep: $('btnStep'),
            btnReset: $('btnReset'),

            // Quick demo scenario buttons
            btnDemoDeadlock: $('btnDemoDeadlock'),
            btnDemoStarvation: $('btnDemoStarvation'),

            // Narrative & Next Event
            narrativeWhat: $('narrativeWhat'),
            narrativeWhy: $('narrativeWhy'),
            narrativeNext: $('narrativeNext'),
            nextEventPreview: $('nextEventPreview'),

            // Alert banners
            deadlockBanner: $('deadlockBanner'),
            deadlockCycleText: $('deadlockCycleText'),
            deadlockExplanation: $('deadlockExplanation'),
            deadlockBreakdown: $('deadlockBreakdown'),
            starvationBanner: $('starvationBanner'),
            starvationMessage: $('starvationMessage'),

            // Inspector tabs
            tabBtns: document.querySelectorAll('.inspector-tab-btn'),
            tabPanels: document.querySelectorAll('.inspector-tab-panel'),
            philosopherDetails: $('philosopherDetails'),
            forkStatusList: $('forkStatusList'),
            algorithmStatusPanel: $('algorithmStatusPanel'),
            wfgContainer: $('wfgContainer'),

            // Algorithm explanation card
            algoExplainTitle: $('algoExplainTitle'),
            algoExplainRisk: $('algoExplainRisk'),
            algoExplainSummary: $('algoExplainSummary'),
            algoExplainHow: $('algoExplainHow'),
            algoExplainAnalogy: $('algoExplainAnalogy'),

            // Coffman conditions live indicators
            condMutual: $('condMutual'),
            condHoldWait: $('condHoldWait'),
            condNoPreempt: $('condNoPreempt'),
            condCircular: $('condCircular'),

            // Statistics KPIs
            statMeals: $('statMeals'),
            statAllocations: $('statAllocations'),
            statReleases: $('statReleases'),
            statEating: $('statEating'),
            statHungry: $('statHungry'),
            statWaiting: $('statWaiting'),
            statAvailForks: $('statAvailForks'),
            statOccForks: $('statOccForks'),
            statSimTime: $('statSimTime'),
            statAvgWait: $('statAvgWait'),
            statMaxWait: $('statMaxWait'),
            statUtilization: $('statUtilization'),
            statDeadlocks: $('statDeadlocks'),
            statStarvation: $('statStarvation'),
            statFairness: $('statFairness'),

            // Charts & Per-philosopher table
            mealsChart: $('mealsChart'),
            waitingChart: $('waitingChart'),
            perPhilTableBody: $('perPhilTableBody'),

            // Execution Log
            logPhilosopherFilter: $('logPhilosopherFilter'),
            logTypeFilter: $('logTypeFilter'),
            btnClearLog: $('btnClearLog'),
            executionLogBody: $('executionLogBody'),
            logCountLabel: $('logCountLabel'),

            // Comparison section
            btnRecordRun: $('btnRecordRun'),
            btnRunBenchmark: $('btnRunBenchmark'),
            btnClearComparison: $('btnClearComparison'),
            comparisonTableBody: $('comparisonTableBody'),
            comparisonNote: $('comparisonNote'),
            algoReferenceBody: $('algoReferenceBody')
        };
    }

    _populateStaticSelectors() {
        // Algorithm selector
        this.dom.algorithmSelect.innerHTML = ALGORITHM_LIST.map(
            (algo) => `<option value="${algo.id}">${algo.name}</option>`
        ).join('');

        // Static reference matrix for all 5 algorithms
        this.dom.algoReferenceBody.innerHTML = ALGORITHM_LIST.map(
            (algo) => `
            <tr>
                <td><strong>${algo.shortName}</strong></td>
                <td>${algo.deadlockRisk}</td>
                <td>Yes (1 owner/fork)</td>
                <td>Non-adjacent</td>
                <td>${algo.strengths.join(' ')}</td>
                <td>${algo.limitations.join(' ')}</td>
            </tr>`
        ).join('');
    }

    _bindEvents() {
        // Top-level view tabs
        this.dom.viewTabBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.view;
                this.dom.viewTabBtns.forEach((b) => {
                    const active = b.dataset.view === target;
                    b.classList.toggle('active', active);
                    b.setAttribute('aria-selected', String(active));
                });
                this.dom.viewPanels.forEach((panel) => {
                    panel.classList.toggle('active', panel.dataset.viewPanel === target);
                });
            });
        });

        // Simulation control buttons
        this.dom.btnStart.addEventListener('click', () => {
            const res = this.engine.start();
            this._showFeedback(res.message, res.ok ? 'info' : 'error');
        });

        this.dom.btnPause.addEventListener('click', () => {
            const res = this.engine.pause();
            this._showFeedback(res.message, res.ok ? 'info' : 'error');
        });

        this.dom.btnResume.addEventListener('click', () => {
            const res = this.engine.resume();
            this._showFeedback(res.message, res.ok ? 'info' : 'error');
        });

        this.dom.btnStep.addEventListener('click', () => {
            const res = this.engine.stepOnce();
            if (!res.executed) {
                this._showFeedback(res.reason, 'error');
            }
        });

        this.dom.btnReset.addEventListener('click', () => {
            if (
                this.latestSnapshot &&
                this.latestSnapshot.status === SIM_STATUS.RUNNING &&
                this.latestSnapshot.statistics.totalMeals >= 5
            ) {
                const confirmed = window.confirm(
                    'Reset the running simulation and clear current execution statistics?'
                );
                if (!confirmed) return;
            }
            this.engine.reset();
            this._showFeedback('Simulation reset to initial state (t = 0).', 'info');
        });

        // Algorithm selector
        this.dom.algorithmSelect.addEventListener('change', (e) => {
            const res = this.engine.setAlgorithm(e.target.value);
            if (!res.ok) {
                e.target.value = this.engine.algorithmId;
                this._showFeedback(res.message, 'error');
            } else {
                this._showFeedback(res.message, 'info');
            }
        });

        // Mode selector
        this.dom.modeSelect.addEventListener('change', (e) => {
            const res = this.engine.setMode(e.target.value);
            if (!res.ok) {
                e.target.value = this.engine.mode;
                this._showFeedback(res.message, 'error');
            } else {
                this._showFeedback(res.message, 'info');
            }
        });

        // Philosopher count slider
        this.dom.philosopherCountInput.addEventListener('change', (e) => {
            const res = this.engine.setPhilosopherCount(e.target.value);
            if (!res.ok) {
                e.target.value = String(this.engine.philosopherCount);
                this._showFeedback(res.message, 'error');
            } else {
                this.selectedPhilosopherId = 0;
                this.selectedForkId = null;
                this._showFeedback(res.message, 'info');
            }
        });

        this.dom.philosopherCountInput.addEventListener('input', (e) => {
            this.dom.philosopherCountValue.textContent = String(e.target.value);
        });

        // Speed selector (allowed live without altering simulation logic)
        this.dom.speedSelect.addEventListener('change', (e) => {
            const res = this.engine.setSpeed(e.target.value);
            this._showFeedback(res.message, res.ok ? 'info' : 'error');
        });

        // Stop condition selector
        this.dom.stopConditionSelect.addEventListener('change', (e) => {
            const res = this.engine.setStopCondition(e.target.value);
            if (!res.ok) {
                e.target.value = this.engine.stopCondition;
                this._showFeedback(res.message, 'error');
            } else {
                this._showFeedback(res.message, 'info');
            }
        });

        // Starvation threshold slider
        this.dom.starvationThresholdInput.addEventListener('input', (e) => {
            this.dom.starvationThresholdValue.textContent = `${e.target.value} ticks`;
        });
        this.dom.starvationThresholdInput.addEventListener('change', (e) => {
            const res = this.engine.setStarvationThreshold(e.target.value);
            if (!res.ok) {
                e.target.value = String(this.engine.starvationThreshold);
                this.dom.starvationThresholdValue.textContent = `${this.engine.starvationThreshold} ticks`;
                this._showFeedback(res.message, 'error');
            } else {
                this._showFeedback(res.message, 'info');
            }
        });

        // One-click classroom demonstration presets
        this.dom.btnDemoDeadlock.addEventListener('click', () => {
            if (this.engine.status === SIM_STATUS.RUNNING) {
                this.engine.pause();
            }
            this.engine.algorithmId = ALGORITHMS.NAIVE;
            this.engine.mode = SIM_MODES.DEADLOCK_DEMO;
            this.engine.reset();
            this._showFeedback(
                'Deadlock Demo loaded: Naive algorithm + simultaneous hunger. Press Step or Start to watch circular wait form.',
                'info'
            );
        });

        this.dom.btnDemoStarvation.addEventListener('click', () => {
            if (this.engine.status === SIM_STATUS.RUNNING) {
                this.engine.pause();
            }
            this.engine.algorithmId = ALGORITHMS.RESOURCE_ORDERING;
            this.engine.mode = SIM_MODES.STARVATION_DEMO;
            this.engine.starvationThreshold = 10;
            this.engine.reset();
            this._showFeedback(
                "Starvation Demo loaded: P0 & P2 cycle rapidly across P1's forks. Watch P1 cross the 10-tick threshold while meals keep completing.",
                'info'
            );
        });

        // Inspector tabs
        this.dom.tabBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                this._switchInspectorTab(btn.dataset.tab);
            });
        });

        // Log filters
        this.dom.logPhilosopherFilter.addEventListener('change', (e) => {
            this.logPhilosopherFilter = e.target.value;
            if (this.latestSnapshot) this._renderEventLog(this.latestSnapshot);
        });

        this.dom.logTypeFilter.addEventListener('change', (e) => {
            this.logTypeFilter = e.target.value;
            if (this.latestSnapshot) this._renderEventLog(this.latestSnapshot);
        });

        this.dom.btnClearLog.addEventListener('click', () => {
            this.engine.clearLog();
            this._showFeedback('Execution log cleared.', 'info');
        });

        // Comparison actions
        this.dom.btnRecordRun.addEventListener('click', () => this._recordCurrentRun());
        this.dom.btnRunBenchmark.addEventListener('click', () => this._runFairBenchmark());
        this.dom.btnClearComparison.addEventListener('click', () => {
            this.comparisonRuns = clearComparisonRuns();
            this._renderComparisonTable();
            this._showFeedback('Saved comparison runs cleared.', 'info');
        });
    }

    _switchInspectorTab(tabKey) {
        this.activeInspectorTab = tabKey;
        this.dom.tabBtns.forEach((btn) => {
            const active = btn.dataset.tab === tabKey;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
        });
        this.dom.tabPanels.forEach((panel) => {
            panel.classList.toggle('active', panel.dataset.panel === tabKey);
        });
    }

    _selectPhilosopher(pid) {
        this.selectedPhilosopherId = pid;
        this.selectedForkId = null;
        this._switchInspectorTab('philosopher');
        if (this.latestSnapshot) {
            this.visualizer.render(this.latestSnapshot, {
                selectedPhilosopherId: this.selectedPhilosopherId,
                selectedForkId: this.selectedForkId
            });
            this._renderPhilosopherDetails(this.latestSnapshot);
        }
    }

    _selectFork(fid) {
        this.selectedForkId = fid;
        this._switchInspectorTab('forks');
        if (this.latestSnapshot) {
            this.visualizer.render(this.latestSnapshot, {
                selectedPhilosopherId: this.selectedPhilosopherId,
                selectedForkId: this.selectedForkId
            });
            this._renderForkStatus(this.latestSnapshot);
        }
    }

    _showFeedback(message, kind = 'info') {
        const el = this.dom.feedbackToast;
        el.textContent = message;
        el.className = `feedback-toast visible toast-${kind}`;
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => {
            el.classList.remove('visible');
        }, 4200);
    }

    // -----------------------------------------------------------------------
    // Main reactive UI update driven by engine snapshots
    // -----------------------------------------------------------------------
    _onStateUpdate(snapshot) {
        this.latestSnapshot = snapshot;

        if (this.selectedPhilosopherId >= snapshot.philosopherCount) {
            this.selectedPhilosopherId = 0;
        }

        this._renderNavAndControls(snapshot);
        this.visualizer.render(snapshot, {
            selectedPhilosopherId: this.selectedPhilosopherId,
            selectedForkId: this.selectedForkId
        });
        this._renderNarrative(snapshot);
        this._renderAlerts(snapshot);
        this._renderPhilosopherDetails(snapshot);
        this._renderForkStatus(snapshot);
        this._renderAlgorithmPanel(snapshot);
        this._renderCoffmanConditions(snapshot);
        this._renderStatistics(snapshot);
        this._renderEventLog(snapshot);
    }

    _renderNavAndControls(snapshot) {
        const statusMap = {
            [SIM_STATUS.READY]: { text: 'Ready', cls: 'status-ready' },
            [SIM_STATUS.RUNNING]: { text: 'Running', cls: 'status-running' },
            [SIM_STATUS.PAUSED]: { text: 'Paused', cls: 'status-paused' },
            [SIM_STATUS.DEADLOCK]: { text: 'Deadlock Detected', cls: 'status-deadlock' },
            [SIM_STATUS.COMPLETED]: { text: 'Completed', cls: 'status-completed' }
        };
        const st = statusMap[snapshot.status] || statusMap.READY;
        this.dom.navStatusBadge.textContent = st.text;
        this.dom.navStatusBadge.className = `status-badge ${st.cls}`;
        this.dom.navClock.textContent = `t = ${snapshot.simTime}`;

        // Sync inputs
        this.dom.algorithmSelect.value = snapshot.algorithmId;
        this.dom.modeSelect.value = snapshot.mode;
        this.dom.philosopherCountInput.value = String(snapshot.philosopherCount);
        this.dom.philosopherCountValue.textContent = String(snapshot.philosopherCount);
        this.dom.speedSelect.value = snapshot.speed;
        this.dom.stopConditionSelect.value = snapshot.stopCondition;
        this.dom.starvationThresholdInput.value = String(snapshot.starvationThreshold);
        this.dom.starvationThresholdValue.textContent = `${snapshot.starvationThreshold} ticks`;

        const isRunning = snapshot.status === SIM_STATUS.RUNNING;
        const isPaused = snapshot.status === SIM_STATUS.PAUSED;
        const isEnded = snapshot.status === SIM_STATUS.DEADLOCK || snapshot.status === SIM_STATUS.COMPLETED;

        // Disable invalid controls cleanly
        this.dom.btnStart.disabled = isRunning || isPaused || isEnded;
        this.dom.btnPause.disabled = !isRunning;
        this.dom.btnResume.disabled = !isPaused;
        this.dom.btnStep.disabled = isRunning || isEnded;
        this.dom.btnReset.disabled = false;

        // Prevent changing algorithm / philosopher count / mode mid-execution
        this.dom.algorithmSelect.disabled = isRunning;
        this.dom.modeSelect.disabled = isRunning;
        this.dom.philosopherCountInput.disabled = isRunning;

        this.dom.configHelperText.textContent = isRunning
            ? 'Pause or Reset to change algorithm, mode, or philosopher count. Speed and Stop After can be adjusted live.'
            : `Configured ${snapshot.philosopherCount} philosophers (P0–P${snapshot.philosopherCount - 1}) sharing ${snapshot.philosopherCount} forks (F0–F${snapshot.philosopherCount - 1}).`;

        // Sync log philosopher filter options if count changed
        const expectedOptions = snapshot.philosopherCount + 1;
        if (this.dom.logPhilosopherFilter.options.length !== expectedOptions) {
            let html = '<option value="all">All Philosophers</option>';
            for (let i = 0; i < snapshot.philosopherCount; i++) {
                html += `<option value="${i}">P${i}</option>`;
            }
            this.dom.logPhilosopherFilter.innerHTML = html;
            this.dom.logPhilosopherFilter.value = 'all';
            this.logPhilosopherFilter = 'all';
        }
    }

    _renderNarrative(snapshot) {
        this.dom.narrativeWhat.textContent = snapshot.narrative.what;
        this.dom.narrativeWhy.textContent = snapshot.narrative.why;
        this.dom.narrativeNext.textContent = snapshot.narrative.next;

        if (snapshot.status === SIM_STATUS.DEADLOCK) {
            this.dom.nextEventPreview.textContent = 'Halted — system deadlocked';
        } else if (snapshot.status === SIM_STATUS.COMPLETED) {
            this.dom.nextEventPreview.textContent = 'Completed — click Reset to run again';
        } else if (snapshot.nextEvent) {
            const ev = snapshot.nextEvent;
            this.dom.nextEventPreview.textContent = `Next: t=${ev.time} • P${ev.philosopherId} (${ev.type.replace(/_/g, ' ').toLowerCase()})`;
        } else {
            this.dom.nextEventPreview.textContent = 'Queue empty';
        }
    }

    _renderAlerts(snapshot) {
        // Deadlock Banner
        if (snapshot.deadlock.detected) {
            this.dom.deadlockBanner.classList.remove('hidden');
            this.dom.deadlockCycleText.textContent = snapshot.deadlock.cycleText;
            this.dom.deadlockExplanation.textContent = snapshot.deadlock.explanation;
            this.dom.deadlockBreakdown.innerHTML = snapshot.deadlock.breakdown
                .map(
                    (b) =>
                        `<span class="cycle-chip"><strong>${b.label}</strong> holds F${b.heldForks.join(', F')} → wants F${b.requestedFork}</span>`
                )
                .join('');
        } else {
            this.dom.deadlockBanner.classList.add('hidden');
        }

        // Starvation Banner (independent of deadlock)
        const starvingPhils = snapshot.philosophers.filter((p) => p.starving);
        if (starvingPhils.length > 0 && !snapshot.deadlock.detected) {
            this.dom.starvationBanner.classList.remove('hidden');
            this.dom.starvationMessage.textContent = starvingPhils
                .map(
                    (p) =>
                        `${p.label} has waited ${p.currentWait} ticks (threshold: ${snapshot.starvationThreshold} ticks, ${p.consecutiveFailedRequests} failed retries) while others keep eating.`
                )
                .join(' | ');
        } else {
            this.dom.starvationBanner.classList.add('hidden');
        }
    }

    _renderPhilosopherDetails(snapshot) {
        const p = snapshot.philosophers[this.selectedPhilosopherId];
        if (!p) return;
        const meta = STATE_META[p.state];

        const heldLabel =
            p.heldForks.length > 0 ? p.heldForks.map((fid) => `F${fid}`).join(', ') : 'None (0 forks)';
        const reqLabel = p.requestedFork !== null ? `F${p.requestedFork}` : 'None';

        const historyRows = p.history
            .slice(0, 8)
            .map(
                (h) => `
                <li>
                    <span class="hist-time">t=${h.time}</span>
                    <span class="hist-trans">${h.from ? `${h.from} → ` : ''}${h.to}</span>
                    <span class="hist-reason">${h.reason}</span>
                </li>`
            )
            .join('');

        this.dom.philosopherDetails.innerHTML = `
            <div class="inspector-header">
                <div>
                    <h4>Philosopher ${p.label}</h4>
                    <span class="subtle-meta">Neighbors: P${p.leftNeighborId} (left), P${p.rightNeighborId} (right)</span>
                </div>
                <span class="state-pill state-pill-${p.state}">${meta.symbol} ${meta.label}</span>
            </div>
            <p class="inspector-desc">${meta.shortDesc}</p>
            <div class="detail-grid">
                <div class="detail-item"><span>Adjacent Forks</span><strong>F${p.leftForkId} (L) &amp; F${p.rightForkId} (R)</strong></div>
                <div class="detail-item"><span>Currently Held</span><strong>${heldLabel}</strong></div>
                <div class="detail-item"><span>Requested Fork</span><strong>${reqLabel}</strong></div>
                <div class="detail-item"><span>Meals Completed</span><strong>${p.mealsCompleted}</strong></div>
                <div class="detail-item"><span>Current Wait</span><strong>${p.currentWait} ticks</strong></div>
                <div class="detail-item"><span>Total Wait Time</span><strong>${p.totalWait} ticks</strong></div>
                <div class="detail-item"><span>Failed Retries</span><strong>${p.consecutiveFailedRequests} current / ${p.totalFailedRequests} total</strong></div>
                <div class="detail-item"><span>Alerts</span><strong>${
                    p.inDeadlock ? 'In Deadlock Cycle' : p.starving ? 'Starvation Warning' : 'Normal'
                }</strong></div>
            </div>
            <div class="mini-history">
                <h5>Recent State Transitions</h5>
                <ul>${historyRows}</ul>
            </div>
        `;
    }

    _renderForkStatus(snapshot) {
        this.dom.forkStatusList.innerHTML = snapshot.forks
            .map((f) => {
                const isSelected = this.selectedForkId === f.id;
                const isDeadlock = snapshot.deadlock.involvedForks.includes(f.id);
                const statusBadge = isDeadlock
                    ? '<span class="fork-badge badge-dl">Deadlocked</span>'
                    : f.isAvailable
                    ? '<span class="fork-badge badge-free">Available</span>'
                    : `<span class="fork-badge badge-held">Held by P${f.owner}</span>`;
                const reqText =
                    f.requestedBy.length > 0
                        ? `Requested by ${f.requestedBy.map((id) => `P${id}`).join(', ')}`
                        : 'No waiting requests';

                return `
                    <div class="fork-row ${isSelected ? 'selected-row' : ''}" data-fork-id="${f.id}">
                        <div class="fork-row-top">
                            <strong>${f.label}</strong>
                            <span class="subtle-meta">Between P${f.adjacentPhilosophers[0]} &amp; P${f.adjacentPhilosophers[1]}</span>
                            ${statusBadge}
                        </div>
                        <div class="fork-row-sub">
                            <span>${reqText}</span>
                            <span>${f.allocationCount} alloc • ${f.releaseCount} rel</span>
                        </div>
                    </div>`;
            })
            .join('');

        this.dom.forkStatusList.querySelectorAll('.fork-row').forEach((row) => {
            row.addEventListener('click', () => {
                this._selectFork(Number(row.dataset.forkId));
            });
        });
    }

    _renderAlgorithmPanel(snapshot) {
        const info = snapshot.algorithmStatus;
        this.dom.algorithmStatusPanel.innerHTML = `
            <h4>${info.title}</h4>
            <p class="algo-live-summary">${info.summary}</p>
            <div class="algo-status-list">
                ${info.items
                    .map(
                        (it) => `
                        <div class="algo-status-item">
                            <span>${it.label}</span>
                            <strong>${it.value}</strong>
                        </div>`
                    )
                    .join('')}
            </div>
        `;

        // Live Wait-For Graph SVG
        renderWaitForGraph(this.dom.wfgContainer, snapshot.deadlock);

        // Update educational algorithm explanation panel
        const algo = snapshot.algorithm;
        this.dom.algoExplainTitle.textContent = algo.name;
        this.dom.algoExplainRisk.textContent = algo.deadlockRisk;
        this.dom.algoExplainSummary.textContent = algo.summary;
        this.dom.algoExplainHow.textContent = algo.howItWorks;
        this.dom.algoExplainAnalogy.textContent = algo.analogy;
    }

    _renderCoffmanConditions(snapshot) {
        const c = snapshot.deadlock.conditions;
        const setCond = (el, active, text) => {
            el.classList.toggle('cond-active', active);
            el.querySelector('.cond-state').textContent = text;
        };
        setCond(this.dom.condMutual, c.mutualExclusion, c.mutualExclusion ? 'Active (forks exclusively held)' : 'Idle');
        setCond(this.dom.condHoldWait, c.holdAndWait, c.holdAndWait ? 'Active (holding 1 fork, waiting)' : 'Not active');
        setCond(this.dom.condNoPreempt, c.noPreemption, c.noPreemption ? 'Active (forks not forcibly taken)' : 'Idle');
        setCond(this.dom.condCircular, c.circularWait, c.circularWait ? 'CYCLE DETECTED' : 'Prevented / None');
    }

    _renderStatistics(snapshot) {
        const s = snapshot.statistics;

        this.dom.statMeals.textContent = String(s.totalMeals);
        this.dom.statAllocations.textContent = String(s.totalAllocations);
        this.dom.statReleases.textContent = String(s.totalReleases);
        this.dom.statEating.textContent = String(s.eatingCount);
        this.dom.statHungry.textContent = String(s.hungryCount);
        this.dom.statWaiting.textContent = String(s.waitingCount);
        this.dom.statAvailForks.textContent = String(s.availableForks);
        this.dom.statOccForks.textContent = String(s.occupiedForks);
        this.dom.statSimTime.textContent = `${s.simTime} ticks`;
        this.dom.statAvgWait.textContent = `${s.avgWaitingTime} t`;
        this.dom.statMaxWait.textContent = `${s.maxWaitingTime} t`;
        this.dom.statUtilization.textContent = `${s.resourceUtilization}%`;
        this.dom.statDeadlocks.textContent = String(s.deadlockOccurrences);
        this.dom.statStarvation.textContent = String(s.starvationWarnings);
        this.dom.statFairness.textContent = `${s.fairness.jainIndex} (${s.fairness.label})`;

        // Charts
        const maxMeals = Math.max(...s.perPhilosopher.map((x) => x.mealsCompleted));
        renderBarChart(this.dom.mealsChart, {
            data: s.perPhilosopher.map((p) => ({
                label: p.label,
                value: p.mealsCompleted,
                highlight: p.mealsCompleted === maxMeals && p.mealsCompleted > 0
            })),
            barColor: '#16a34a',
            highlightColor: '#15803d',
            emptyText: 'Start simulation to see meal counts.'
        });

        renderBarChart(this.dom.waitingChart, {
            data: s.perPhilosopher.map((p) => ({
                label: p.label,
                value: p.totalWait,
                highlight: p.starving || p.inDeadlock
            })),
            unit: 't',
            barColor: '#2563eb',
            highlightColor: '#dc2626',
            emptyText: 'Start simulation to see waiting times.'
        });

        // Per-philosopher metrics table
        this.dom.perPhilTableBody.innerHTML = s.perPhilosopher
            .map((p) => {
                const meta = STATE_META[p.state];
                return `
                    <tr>
                        <td><strong>${p.label}</strong></td>
                        <td><span class="state-pill state-pill-${p.state}">${meta.symbol} ${meta.label}</span></td>
                        <td>${p.mealsCompleted}</td>
                        <td>${p.currentWait} t</td>
                        <td>${p.totalWait} t</td>
                        <td>${p.maxWait} t</td>
                    </tr>`;
            })
            .join('');
    }

    _renderEventLog(snapshot) {
        const filtered = this.engine.eventLog.getFiltered({
            philosopherFilter: this.logPhilosopherFilter,
            typeFilter: this.logTypeFilter
        });

        this.dom.logCountLabel.textContent = `${filtered.length} shown (${snapshot.logEntries.length} total)`;

        if (filtered.length === 0) {
            this.dom.executionLogBody.innerHTML =
                '<p class="empty-state">No matching execution events yet. Press Start or Step to generate live events.</p>';
            return;
        }

        this.dom.executionLogBody.innerHTML = filtered
            .slice(0, 140)
            .map((entry) => {
                const pTag = entry.philosopherId !== null ? `<span class="log-entity">P${entry.philosopherId}</span>` : '';
                const fTag = entry.forkId !== null ? `<span class="log-entity log-fork">F${entry.forkId}</span>` : '';
                return `
                    <div class="log-entry log-type-${entry.type}">
                        <span class="log-time">t=${String(entry.simTime).padStart(3, '0')}</span>
                        <span class="log-badge">${entry.type}</span>
                        ${pTag}${fTag}
                        <span class="log-msg">${entry.message}</span>
                    </div>`;
            })
            .join('');
    }

    // -----------------------------------------------------------------------
    // Real Algorithm Comparison (recorded runs & fair same-condition benchmark)
    // -----------------------------------------------------------------------
    _recordCurrentRun() {
        const snap = this.latestSnapshot;
        if (!snap || snap.statistics.processedEvents === 0) {
            this._showFeedback('Run at least one event before recording a simulation result.', 'error');
            return;
        }

        const record = {
            id: `${snap.algorithmId}-${snap.philosopherCount}-${snap.mode}-${Date.now()}`,
            algorithm: snap.algorithmId,
            algorithmName: snap.algorithm.shortName,
            philosopherCount: snap.philosopherCount,
            mode: snap.mode,
            source: 'manual',
            simTime: snap.simTime,
            eventsRun: snap.statistics.processedEvents,
            totalMeals: snap.statistics.totalMeals,
            avgWaitingTime: snap.statistics.avgWaitingTime,
            maxWaitingTime: snap.statistics.maxWaitingTime,
            resourceUtilization: snap.statistics.resourceUtilization,
            peakConcurrentEaters: snap.statistics.peakConcurrentEaters,
            deadlockOccurrences: snap.statistics.deadlockOccurrences,
            starvationWarnings: snap.statistics.starvationWarnings,
            fairnessIndex: snap.statistics.fairness.jainIndex,
            recordedAt: new Date().toLocaleTimeString()
        };

        this.comparisonRuns = saveComparisonRun(record);
        this._renderComparisonTable();
        this._showFeedback(
            `Recorded ${record.algorithmName} run (${record.totalMeals} meals, ${record.deadlockOccurrences} deadlocks).`,
            'info'
        );
    }

    _runFairBenchmark() {
        const count = this.engine.philosopherCount;
        const mode = this.engine.mode === SIM_MODES.RANDOM ? SIM_MODES.DETERMINISTIC : this.engine.mode;
        const threshold = this.engine.starvationThreshold;

        let updated = this.comparisonRuns;
        for (const algo of ALGORITHM_LIST) {
            const result = SimulationEngine.runBenchmark({
                algorithmId: algo.id,
                philosopherCount: count,
                mode,
                maxEvents: 90,
                starvationThreshold: threshold
            });
            updated = saveComparisonRun(result);
        }

        this.comparisonRuns = updated;
        this._renderComparisonTable();
        this._showFeedback(
            `Completed fair 5-algorithm benchmark (${count} philosophers, ${mode} mode, up to 90 events each).`,
            'info'
        );
    }

    _renderComparisonTable() {
        if (!this.comparisonRuns.length) {
            this.dom.comparisonTableBody.innerHTML = `
                <tr>
                    <td colspan="10" class="empty-cell">
                        No recorded runs yet. Run any simulation and click <strong>Record Run</strong>, or click <strong>Run 5-Algo Benchmark</strong> to compare all algorithms under identical conditions.
                    </td>
                </tr>`;
            return;
        }

        this.dom.comparisonTableBody.innerHTML = this.comparisonRuns
            .map((r) => {
                const dlBadge =
                    r.deadlockOccurrences > 0
                        ? `<span class="cmp-badge cmp-bad">${r.deadlockOccurrences} Deadlock</span>`
                        : `<span class="cmp-badge cmp-good">None</span>`;
                return `
                    <tr>
                        <td><strong>${r.algorithmName}</strong> <span class="subtle-tag">${r.source}</span></td>
                        <td>${r.philosopherCount}</td>
                        <td>${r.mode}</td>
                        <td>${r.simTime} t (${r.eventsRun} ev)</td>
                        <td><strong>${r.totalMeals}</strong></td>
                        <td>${r.avgWaitingTime} t</td>
                        <td>${r.resourceUtilization}%</td>
                        <td>${r.peakConcurrentEaters}</td>
                        <td>${dlBadge}</td>
                        <td>${r.fairnessIndex}</td>
                    </tr>`;
            })
            .join('');
    }
}

// Initialize once DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    window.__dpSimulatorApp = new SimulatorApp();
});