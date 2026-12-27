/**
 * simulation.js
 * Central Discrete-Event Simulation Engine for the Dining Philosophers Problem.
 *
 * Key architecture principles:
 * - Zero DOM manipulation inside the engine (pure state & logic).
 * - Single managed timer loop; changing speed never alters simulation ticks or algorithm behavior.
 * - Automatic execution and single-step mode invoke the EXACT SAME step() method.
 * - Strict invariant validation after every event (mutual exclusion, no eating without 2 forks).
 */

import {
    ALGORITHMS,
    CONFIG_LIMITS,
    EVENT_TYPES,
    LOG_TYPES,
    PHILOSOPHER_STATES,
    SIM_MODES,
    SIM_STATUS,
    SPEED_PRESETS,
    createSeededRng,
    validatePhilosopherCount,
    validateStarvationThreshold
} from './state.js';
import { Philosopher } from './philosopher.js';
import { Fork } from './fork.js';
import { getAlgorithmById } from './algorithms.js';
import { detectDeadlock } from './deadlock.js';
import { evaluateStarvation } from './starvation.js';
import { StatisticsTracker } from './statistics.js';
import { EventLog } from './eventLog.js';

export class SimulationEngine {
    constructor(options = {}) {
        this.philosopherCount = options.philosopherCount ?? CONFIG_LIMITS.DEFAULT_PHILOSOPHERS;
        this.algorithmId = options.algorithmId ?? ALGORITHMS.NAIVE;
        this.mode = options.mode ?? SIM_MODES.DETERMINISTIC;
        this.speed = options.speed ?? 'normal';
        this.stopCondition = options.stopCondition ?? 'meals:15';
        this.starvationThreshold =
            options.starvationThreshold ?? CONFIG_LIMITS.DEFAULT_STARVATION_THRESHOLD;
        this.seed = options.seed ?? CONFIG_LIMITS.DEFAULT_SEED;

        this.listeners = new Set();
        this.timerId = null;

        this.stats = new StatisticsTracker();
        this.eventLog = new EventLog(400);

        this.reset();
    }

    /**
     * Subscribes a UI renderer or test observer to state snapshots.
     */
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    emit() {
        const snapshot = this.getSnapshot();
        for (const fn of this.listeners) {
            fn(snapshot);
        }
    }

    /**
     * Clears any active automatic execution timer.
     */
    clearTimer() {
        if (this.timerId !== null) {
            clearTimeout(this.timerId);
            this.timerId = null;
        }
    }

    /**
     * Resets the entire simulation cleanly to tick 0.
     */
    reset() {
        this.clearTimer();

        const validCount = validatePhilosopherCount(this.philosopherCount);
        this.philosopherCount = validCount.value;

        this.simTime = 0;
        this.status = SIM_STATUS.READY;
        this.eventSeq = 0;
        this.eventQueue = [];
        this.activePhilosopherId = null;

        this.algorithm = getAlgorithmById(this.algorithmId);
        this.rng =
            this.mode === SIM_MODES.RANDOM
                ? () => Math.random()
                : createSeededRng(this.seed);

        this.philosophers = [];
        this.forks = [];
        for (let i = 0; i < this.philosopherCount; i++) {
            this.philosophers.push(new Philosopher(i, this.philosopherCount));
            this.forks.push(new Fork(i, this.philosopherCount));
        }

        this.algoCtx = this.algorithm.createContext(this.philosophers, this.forks);
        this.stats.reset();
        this.eventLog.clear();

        this.deadlockReport = detectDeadlock(this.philosophers, this.forks);
        this.starvationReport = evaluateStarvation({
            philosophers: this.philosophers,
            simTime: 0,
            totalMeals: 0,
            threshold: this.starvationThreshold,
            isDeadlocked: false
        });

        this.narrative = {
            what: 'Simulation ready at tick t = 0.',
            why: `${this.philosopherCount} philosophers are Thinking and all ${this.philosopherCount} forks are available.`,
            next: `Press Start or Step to run the ${this.algorithm.name} algorithm.`
        };

        this.lastEvent = null;

        this.log(
            LOG_TYPES.SYSTEM,
            `Initialized ${this.philosopherCount} philosophers & ${this.philosopherCount} forks using ${this.algorithm.name} (${this.mode} mode).`
        );

        this._scheduleInitialEvents();
        this.emit();
    }

    /**
     * Schedules initial BECOME_HUNGRY events according to the chosen simulation mode.
     */
    _scheduleInitialEvents() {
        const n = this.philosopherCount;

        if (this.mode === SIM_MODES.DEADLOCK_DEMO) {
            for (let i = 0; i < n; i++) {
                this.scheduleEvent(
                    1,
                    EVENT_TYPES.BECOME_HUNGRY,
                    i,
                    `P${i} becomes hungry simultaneously (deadlock test)`
                );
            }
            return;
        }

        if (this.mode === SIM_MODES.STARVATION_DEMO) {
            for (let i = 0; i < n; i++) {
                let t = 5 + (i % 3);
                if (i === 0) t = 1;
                else if (i === 1) t = 2;
                else if (n > 2 && i === 2) t = 5;
                this.scheduleEvent(
                    t,
                    EVENT_TYPES.BECOME_HUNGRY,
                    i,
                    `P${i} becomes hungry (starvation contention test)`
                );
            }
            return;
        }

        for (let i = 0; i < n; i++) {
            const delay = this._nextThinkDuration(i, true);
            this.scheduleEvent(
                delay,
                EVENT_TYPES.BECOME_HUNGRY,
                i,
                `P${i} finishes thinking and becomes hungry`
            );
        }
    }

    _randInt(min, max) {
        return min + Math.floor(this.rng() * (max - min + 1));
    }

    _nextThinkDuration(philosopherId, initial = false) {
        if (this.mode === SIM_MODES.STARVATION_DEMO) {
            if (philosopherId === 0 || (this.philosopherCount > 2 && philosopherId === 2)) {
                return 1;
            }
            return initial ? 2 : 4;
        }
        if (this.mode === SIM_MODES.DEADLOCK_DEMO) {
            return 2;
        }
        return initial ? this._randInt(1, 5) : this._randInt(2, 6);
    }

    _nextEatDuration(philosopherId) {
        if (this.mode === SIM_MODES.STARVATION_DEMO) {
            if (philosopherId === 0 || (this.philosopherCount > 2 && philosopherId === 2)) {
                return 6;
            }
            return 3;
        }
        if (this.mode === SIM_MODES.DEADLOCK_DEMO) {
            return 3;
        }
        return this._randInt(3, 6);
    }

    /**
     * Adds an event to the discrete-event priority queue sorted by (time, seq).
     */
    scheduleEvent(time, type, philosopherId, description = '') {
        const event = {
            seq: ++this.eventSeq,
            time: Math.max(this.simTime, time),
            type,
            philosopherId,
            description
        };
        this.eventQueue.push(event);
        this.eventQueue.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.seq - b.seq));
        return event;
    }

    /**
     * Schedules a RETRY_ACQUIRE only if that philosopher does not already have one queued.
     */
    scheduleUniqueRetry(philosopherId, time, description = '') {
        const exists = this.eventQueue.some(
            (ev) => ev.type === EVENT_TYPES.RETRY_ACQUIRE && ev.philosopherId === philosopherId
        );
        if (!exists) {
            this.scheduleEvent(time, EVENT_TYPES.RETRY_ACQUIRE, philosopherId, description);
        }
    }

    peekNextEvent() {
        return this.eventQueue.length > 0 ? { ...this.eventQueue[0] } : null;
    }

    // -----------------------------------------------------------------------
    // Resource & State helpers invoked by algorithms
    // -----------------------------------------------------------------------

    tryAllocateFork(p, forkId) {
        const fork = this.forks[forkId];
        const res = fork.allocate(p.id, this.simTime);
        if (res.ok) {
            p.addHeldFork(forkId);
            this.stats.recordAllocation();
            this.log(LOG_TYPES.ALLOCATE, `${p.label} acquired ${fork.label}.`, p.id, forkId);
        } else {
            this.stats.recordFailedRequest();
            p.totalFailedRequests += 1;
            this.log(
                LOG_TYPES.REQUEST,
                `${p.label} failed to acquire ${fork.label} (held by P${fork.owner}).`,
                p.id,
                forkId
            );
        }
        return res;
    }

    releaseBothForks(p) {
        const waitersToNotify = new Set();
        const held = [...p.heldForks];

        for (const fid of held) {
            const fork = this.forks[fid];
            for (const wid of fork.requestedBy) {
                if (wid !== p.id) waitersToNotify.add(wid);
            }
            const res = fork.release(p.id, this.simTime);
            if (res.ok) {
                p.removeHeldFork(fid);
                this.stats.recordRelease();
                this.log(LOG_TYPES.RELEASE, `${p.label} released ${fork.label}.`, p.id, fid);
            }
        }
        return [...waitersToNotify];
    }

    markWaiting(p, requestedForkId, reason) {
        const wasWaiting =
            p.state === PHILOSOPHER_STATES.WAITING || p.state === PHILOSOPHER_STATES.BLOCKED;
        if (!wasWaiting) {
            p.eatCountAtWaitStart = this.stats.totalMeals;
        }
        p.requestedFork = requestedForkId;
        if (requestedForkId !== null && this.forks[requestedForkId]) {
            this.forks[requestedForkId].addRequester(p.id);
        }
        p.transitionTo(PHILOSOPHER_STATES.WAITING, this.simTime, reason);
        this.log(LOG_TYPES.WAIT, `${p.label} waiting for F${requestedForkId}: ${reason}`, p.id, requestedForkId);
    }

    markBlocked(p, requestedForkId, reason) {
        const wasWaiting =
            p.state === PHILOSOPHER_STATES.WAITING || p.state === PHILOSOPHER_STATES.BLOCKED;
        if (!wasWaiting) {
            p.eatCountAtWaitStart = this.stats.totalMeals;
        }
        p.requestedFork = requestedForkId;
        if (requestedForkId !== null && this.forks[requestedForkId]) {
            this.forks[requestedForkId].addRequester(p.id);
        }
        p.transitionTo(PHILOSOPHER_STATES.BLOCKED, this.simTime, reason);
        this.log(LOG_TYPES.WAIT, `${p.label} blocked on F${requestedForkId}: ${reason}`, p.id, requestedForkId);
    }

    beginEating(p) {
        for (const f of this.forks) {
            f.removeRequester(p.id);
        }
        p.transitionTo(
            PHILOSOPHER_STATES.EATING,
            this.simTime,
            `Eating with F${p.leftForkId} and F${p.rightForkId}`
        );
        const eatDuration = this._nextEatDuration(p.id);
        this.log(
            LOG_TYPES.EAT,
            `${p.label} started Eating using F${p.leftForkId} & F${p.rightForkId} (duration ${eatDuration} ticks).`,
            p.id,
            p.leftForkId
        );
        this.scheduleEvent(
            this.simTime + eatDuration,
            EVENT_TYPES.FINISH_EATING,
            p.id,
            `${p.label} finishes eating and releases both forks`
        );
    }

    finishEatingAndThink(p) {
        p.mealsCompleted += 1;
        this.stats.recordMealCompleted();
        p.transitionTo(
            PHILOSOPHER_STATES.THINKING,
            this.simTime,
            `Completed meal #${p.mealsCompleted}; returned to Thinking`
        );
        const thinkDuration = this._nextThinkDuration(p.id, false);
        this.scheduleEvent(
            this.simTime + thinkDuration,
            EVENT_TYPES.BECOME_HUNGRY,
            p.id,
            `${p.label} finishes thinking and becomes hungry`
        );
    }

    setEventNarrative(what, why, next) {
        this.narrative = { what, why, next };
    }

    log(type, message, philosopherId = null, forkId = null) {
        this.eventLog.add({
            simTime: this.simTime,
            type,
            philosopherId,
            forkId,
            message
        });
    }

    // -----------------------------------------------------------------------
    // Strict runtime invariant verification
    // -----------------------------------------------------------------------
    validateInvariants() {
        for (const f of this.forks) {
            if (f.owner !== null) {
                const ownerP = this.philosophers[f.owner];
                if (!ownerP || !ownerP.heldForks.includes(f.id)) {
                    throw new Error(`Resource mismatch: ${f.label} owned by P${f.owner} but not in heldForks.`);
                }
            }
        }
        for (const p of this.philosophers) {
            if (p.state === PHILOSOPHER_STATES.EATING) {
                if (!p.hasBothForks()) {
                    throw new Error(`Invariant broken: ${p.label} is EATING without both forks.`);
                }
                const leftN = this.philosophers[p.leftNeighborId];
                const rightN = this.philosophers[p.rightNeighborId];
                if (leftN.state === PHILOSOPHER_STATES.EATING || rightN.state === PHILOSOPHER_STATES.EATING) {
                    throw new Error(`Mutual exclusion violated: adjacent philosophers eating next to ${p.label}.`);
                }
            }
        }
    }

    // -----------------------------------------------------------------------
    // Stop Condition Check (Meals or Ticks limit)
    // -----------------------------------------------------------------------
    _parseStopCondition() {
        if (!this.stopCondition || this.stopCondition === 'unlimited') {
            return { type: 'unlimited', limit: Infinity };
        }
        const [type, rawLimit] = String(this.stopCondition).split(':');
        const limit = Number(rawLimit);
        if ((type === 'meals' || type === 'ticks') && Number.isFinite(limit) && limit > 0) {
            return { type, limit };
        }
        return { type: 'unlimited', limit: Infinity };
    }

    _checkStopCondition() {
        if (this.status === SIM_STATUS.DEADLOCK || this.status === SIM_STATUS.COMPLETED) {
            return false;
        }

        const { type, limit } = this._parseStopCondition();

        if (type === 'meals' && this.stats.totalMeals >= limit) {
            this.clearTimer();
            this.status = SIM_STATUS.COMPLETED;
            this.log(
                LOG_TYPES.SYSTEM,
                `Simulation completed: reached target of ${limit} total meals at t=${this.simTime}.`
            );
            this.setEventNarrative(
                `Simulation Completed (${this.stats.totalMeals} meals finished).`,
                `Reached the stop target of ${limit} total meals at tick t = ${this.simTime}.`,
                `Open Analytics or Compare & Learn to inspect results, or click Reset to run again.`
            );
            return true;
        }

        if (type === 'ticks' && this.simTime >= limit) {
            this.clearTimer();
            this.status = SIM_STATUS.COMPLETED;
            this.log(
                LOG_TYPES.SYSTEM,
                `Simulation completed: reached target clock t=${limit} (${this.stats.totalMeals} meals).`
            );
            this.setEventNarrative(
                `Simulation Completed at tick t = ${this.simTime}.`,
                `Reached the stop target of ${limit} simulation ticks (${this.stats.totalMeals} total meals).`,
                `Open Analytics or Compare & Learn to inspect results, or click Reset to run again.`
            );
            return true;
        }

        return false;
    }

    // -----------------------------------------------------------------------
    // Core Single-Event Step (shared by Automatic mode and Step button)
    // -----------------------------------------------------------------------
    step() {
        if (this.status === SIM_STATUS.DEADLOCK || this.status === SIM_STATUS.COMPLETED) {
            return { executed: false, reason: `Simulation is in ${this.status} state.` };
        }

        if (this.eventQueue.length === 0) {
            this._runDetectors();
            if (this.status !== SIM_STATUS.DEADLOCK) {
                this.status = SIM_STATUS.COMPLETED;
                this.clearTimer();
                this.setEventNarrative(
                    'No further scheduled events.',
                    'All queued simulation events have completed.',
                    'Press Reset to start a fresh run.'
                );
            }
            this.emit();
            return { executed: false, reason: 'Event queue is empty.' };
        }

        const event = this.eventQueue.shift();
        this.simTime = event.time;
        this.activePhilosopherId = event.philosopherId;
        this.lastEvent = event;
        this.stats.recordEventProcessed();

        const p = this.philosophers[event.philosopherId];

        try {
            switch (event.type) {
                case EVENT_TYPES.BECOME_HUNGRY:
                    if (p.state === PHILOSOPHER_STATES.THINKING) {
                        this.algorithm.onBecomeHungry(this, p, this.algoCtx);
                    }
                    break;
                case EVENT_TYPES.REQUEST_SECOND_FORK:
                    this.algorithm.onRequestSecondFork(this, p, this.algoCtx);
                    break;
                case EVENT_TYPES.RETRY_ACQUIRE:
                    this.algorithm.onRetryAcquire(this, p, this.algoCtx);
                    break;
                case EVENT_TYPES.FINISH_EATING:
                    if (p.state === PHILOSOPHER_STATES.EATING) {
                        this.algorithm.onFinishEating(this, p, this.algoCtx);
                    }
                    break;
                default:
                    throw new Error(`Unknown event type: ${event.type}`);
            }

            this.validateInvariants();
            this._runDetectors();
            this._checkStopCondition();
        } catch (err) {
            this.clearTimer();
            this.status = SIM_STATUS.PAUSED;
            this.log(LOG_TYPES.SYSTEM, `Engine safety check error: ${err.message}`);
            this.emit();
            throw err;
        }

        this.emit();
        return { executed: true, event };
    }

    _runDetectors() {
        this.deadlockReport = detectDeadlock(this.philosophers, this.forks);
        if (this.deadlockReport.detected) {
            this.clearTimer();
            this.status = SIM_STATUS.DEADLOCK;
            this.stats.recordDeadlock(this.simTime);

            for (const pid of this.deadlockReport.involvedPhilosophers) {
                const ph = this.philosophers[pid];
                ph.inDeadlock = true;
                if (ph.state !== PHILOSOPHER_STATES.BLOCKED) {
                    ph.transitionTo(
                        PHILOSOPHER_STATES.BLOCKED,
                        this.simTime,
                        `Deadlock cycle detected: ${this.deadlockReport.cycleText}`
                    );
                }
            }

            this.log(
                LOG_TYPES.DEADLOCK,
                `DEADLOCK DETECTED at t=${this.simTime}: ${this.deadlockReport.cycleText}`,
                this.deadlockReport.involvedPhilosophers[0],
                this.deadlockReport.involvedForks[0]
            );

            this.setEventNarrative(
                `DEADLOCK DETECTED: ${this.deadlockReport.cycleText}`,
                this.deadlockReport.explanation,
                `Reset and switch to Resource Ordering, Waiter, Semaphore, or Monitor to see how deadlock is prevented.`
            );
        }

        this.starvationReport = evaluateStarvation({
            philosophers: this.philosophers,
            simTime: this.simTime,
            totalMeals: this.stats.totalMeals,
            threshold: this.starvationThreshold,
            isDeadlocked: this.deadlockReport.detected
        });

        for (const warning of this.starvationReport.newWarnings) {
            this.stats.recordStarvationWarning();
            this.log(LOG_TYPES.STARVATION, `STARVATION WARNING: ${warning.message}`, warning.philosopherId, null);
        }
    }

    // -----------------------------------------------------------------------
    // Execution Controls (Start, Pause, Resume, Step, Speed, Config)
    // -----------------------------------------------------------------------

    start() {
        if (this.status === SIM_STATUS.RUNNING) {
            return { ok: false, message: 'Simulation is already running.' };
        }
        if (this.status === SIM_STATUS.DEADLOCK || this.status === SIM_STATUS.COMPLETED) {
            return { ok: false, message: 'Reset the simulation before starting a new run.' };
        }
        this.status = SIM_STATUS.RUNNING;
        this.emit();
        this._scheduleNextLoopTick();
        return { ok: true, message: 'Simulation started.' };
    }

    pause() {
        if (this.status !== SIM_STATUS.RUNNING) {
            return { ok: false, message: 'Simulation is not currently running.' };
        }
        this.clearTimer();
        this.status = SIM_STATUS.PAUSED;
        this.emit();
        return { ok: true, message: 'Simulation paused.' };
    }

    resume() {
        if (this.status !== SIM_STATUS.PAUSED) {
            return { ok: false, message: 'Simulation can only resume from Paused state.' };
        }
        this.status = SIM_STATUS.RUNNING;
        this.emit();
        this._scheduleNextLoopTick();
        return { ok: true, message: 'Simulation resumed.' };
    }

    stepOnce() {
        if (this.status === SIM_STATUS.RUNNING) {
            this.pause();
        }
        if (this.status === SIM_STATUS.READY) {
            this.status = SIM_STATUS.PAUSED;
        }
        return this.step();
    }

    _scheduleNextLoopTick() {
        this.clearTimer();
        if (this.status !== SIM_STATUS.RUNNING) return;
        const delayMs = (SPEED_PRESETS[this.speed] || SPEED_PRESETS.normal).delayMs;
        this.timerId = setTimeout(() => {
            this.timerId = null;
            if (this.status !== SIM_STATUS.RUNNING) return;
            const res = this.step();
            if (res.executed && this.status === SIM_STATUS.RUNNING) {
                this._scheduleNextLoopTick();
            }
        }, delayMs);
    }

    setSpeed(speedKey) {
        if (!SPEED_PRESETS[speedKey]) {
            return { ok: false, message: 'Invalid simulation speed selected.' };
        }
        this.speed = speedKey;
        if (this.status === SIM_STATUS.RUNNING) {
            this._scheduleNextLoopTick();
        }
        this.emit();
        return { ok: true, message: `Speed set to ${SPEED_PRESETS[speedKey].label}.` };
    }

    setStopCondition(condition) {
        const labels = {
            'meals:15': '15 total meals',
            'meals:30': '30 total meals',
            'ticks:50': '50 simulation ticks',
            'ticks:100': '100 simulation ticks',
            unlimited: 'Endless (manual stop)'
        };
        if (!labels[condition]) {
            return { ok: false, message: 'Invalid stop condition selected.' };
        }
        this.stopCondition = condition;
        this._checkStopCondition();
        this.emit();
        return { ok: true, message: `Stop after: ${labels[condition]}.` };
    }

    setAlgorithm(algorithmId) {
        if (this.status === SIM_STATUS.RUNNING) {
            return { ok: false, message: 'Pause or Reset the simulation before switching algorithms.' };
        }
        this.algorithmId = algorithmId;
        this.reset();
        return { ok: true, message: `Switched to ${this.algorithm.name}.` };
    }

    setMode(mode) {
        if (this.status === SIM_STATUS.RUNNING) {
            return { ok: false, message: 'Pause or Reset before changing simulation mode.' };
        }
        this.mode = mode;
        this.reset();
        return { ok: true, message: `Simulation mode set to ${mode}.` };
    }

    setPhilosopherCount(rawCount) {
        if (this.status === SIM_STATUS.RUNNING) {
            return { ok: false, message: 'Pause or Reset before changing philosopher count.' };
        }
        const check = validatePhilosopherCount(rawCount);
        if (!check.valid) {
            return { ok: false, message: check.error };
        }
        this.philosopherCount = check.value;
        this.reset();
        return { ok: true, message: `Configured ${check.value} philosophers and ${check.value} forks.` };
    }

    setStarvationThreshold(rawThreshold) {
        const check = validateStarvationThreshold(rawThreshold);
        if (!check.valid) {
            return { ok: false, message: check.error };
        }
        this.starvationThreshold = check.value;
        this.starvationReport = evaluateStarvation({
            philosophers: this.philosophers,
            simTime: this.simTime,
            totalMeals: this.stats.totalMeals,
            threshold: this.starvationThreshold,
            isDeadlocked: this.deadlockReport.detected
        });
        this.emit();
        return { ok: true, message: `Starvation warning threshold updated to ${check.value} ticks.` };
    }

    clearLog() {
        this.eventLog.clear();
        this.emit();
    }

    /**
     * Produces a complete read-only snapshot for rendering and analytics.
     */
    getSnapshot() {
        return {
            status: this.status,
            simTime: this.simTime,
            philosopherCount: this.philosopherCount,
            algorithmId: this.algorithmId,
            algorithm: this.algorithm,
            mode: this.mode,
            speed: this.speed,
            stopCondition: this.stopCondition,
            starvationThreshold: this.starvationThreshold,
            activePhilosopherId: this.activePhilosopherId,
            philosophers: this.philosophers.map((p) => p.toSnapshot(this.simTime)),
            forks: this.forks.map((f) => f.toSnapshot(this.simTime)),
            algorithmStatus: this.algorithm.getStatusSnapshot(this.algoCtx, this.philosophers, this.forks),
            deadlock: this.deadlockReport,
            starvation: this.starvationReport,
            statistics: this.stats.computeSnapshot(this.philosophers, this.forks, this.simTime),
            nextEvent: this.peekNextEvent(),
            lastEvent: this.lastEvent ? { ...this.lastEvent } : null,
            narrative: { ...this.narrative },
            logEntries: this.eventLog.getAll()
        };
    }

    /**
     * Runs a synchronous headless benchmark of any algorithm using this exact engine
     * under identical starting conditions for fair, non-fabricated algorithm comparison.
     */
    static runBenchmark({
        algorithmId,
        philosopherCount = 5,
        mode = SIM_MODES.DETERMINISTIC,
        maxEvents = 90,
        starvationThreshold = CONFIG_LIMITS.DEFAULT_STARVATION_THRESHOLD,
        seed = CONFIG_LIMITS.DEFAULT_SEED
    }) {
        const bench = new SimulationEngine({
            algorithmId,
            philosopherCount,
            mode,
            stopCondition: 'unlimited',
            starvationThreshold,
            seed
        });

        for (let i = 0; i < maxEvents; i++) {
            const res = bench.step();
            if (!res.executed || bench.status === SIM_STATUS.DEADLOCK || bench.status === SIM_STATUS.COMPLETED) {
                break;
            }
        }

        const snap = bench.getSnapshot();
        return {
            id: `${algorithmId}-${philosopherCount}-${mode}-${Date.now()}`,
            algorithm: algorithmId,
            algorithmName: snap.algorithm.shortName,
            philosopherCount,
            mode,
            source: 'benchmark',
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
    }
}