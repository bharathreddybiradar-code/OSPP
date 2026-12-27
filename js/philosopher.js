/**
 * philosopher.js
 * Models an independent logical process (Philosopher) with a validated
 * state machine, fork tracking, waiting time tracking, and transition history.
 */

import { PHILOSOPHER_STATES, VALID_TRANSITIONS } from './state.js';

export class Philosopher {
    /**
     * @param {number} id - Zero-based philosopher index (0 .. N-1)
     * @param {number} totalCount - Total number of philosophers
     */
    constructor(id, totalCount) {
        this.id = id;
        this.label = `P${id}`;
        this.totalCount = totalCount;

        // Neighboring forks: left is F[i], right is F[(i + 1) % N]
        this.leftForkId = id;
        this.rightForkId = (id + 1) % totalCount;

        // Neighboring philosophers
        this.leftNeighborId = (id - 1 + totalCount) % totalCount;
        this.rightNeighborId = (id + 1) % totalCount;

        // State machine
        this.state = PHILOSOPHER_STATES.THINKING;
        this.lastStateChangeAt = 0;

        // Resource tracking
        this.heldForks = [];        // array of fork IDs currently held (length 0, 1, or 2)
        this.requestedFork = null;  // fork ID currently being requested/waited on

        // Metrics & diagnostics
        this.mealsCompleted = 0;
        this.totalWaitingTime = 0;
        this.maxSingleWait = 0;
        this.currentWaitStart = null;
        this.hungrySince = null;
        this.consecutiveFailedRequests = 0;
        this.totalFailedRequests = 0;
        this.eatCountAtWaitStart = 0;

        // Alert flags
        this.starving = false;
        this.starvationWarnings = 0;
        this.starvationWarnedThisWait = false;
        this.inDeadlock = false;

        // Transition history (most recent 40 transitions)
        this.history = [
            {
                from: null,
                to: PHILOSOPHER_STATES.THINKING,
                time: 0,
                reason: 'Initialized in Thinking state'
            }
        ];
    }

    /**
     * Returns true if philosopher holds both neighboring forks.
     */
    hasBothForks() {
        return (
            this.heldForks.includes(this.leftForkId) &&
            this.heldForks.includes(this.rightForkId)
        );
    }

    /**
     * Validates and performs a state transition.
     * Enforces that EATING requires holding both forks.
     */
    transitionTo(nextState, simTime, reason = '') {
        if (!Object.values(PHILOSOPHER_STATES).includes(nextState)) {
            throw new Error(`Invalid state "${nextState}" for ${this.label}`);
        }

        if (nextState === PHILOSOPHER_STATES.EATING && !this.hasBothForks()) {
            throw new Error(
                `Invariant violation: ${this.label} cannot enter EATING without both F${this.leftForkId} and F${this.rightForkId}.`
            );
        }

        const allowed = VALID_TRANSITIONS[this.state] || [];
        if (this.state !== nextState && !allowed.includes(nextState)) {
            throw new Error(
                `Invalid state transition for ${this.label}: ${this.state} -> ${nextState}`
            );
        }

        const prevState = this.state;

        // Start tracking wait timer when entering WAITING or BLOCKED
        if (
            (nextState === PHILOSOPHER_STATES.WAITING || nextState === PHILOSOPHER_STATES.BLOCKED) &&
            this.currentWaitStart === null
        ) {
            this.currentWaitStart = simTime;
        }

        // Start hunger clock when moving from THINKING to HUNGRY
        if (nextState === PHILOSOPHER_STATES.HUNGRY) {
            this.hungrySince = simTime;
        }

        // Finalize waiting duration when entering EATING
        if (nextState === PHILOSOPHER_STATES.EATING) {
            this.closeWaitPeriod(simTime);
            this.requestedFork = null;
            this.consecutiveFailedRequests = 0;
            this.starving = false;
            this.starvationWarnedThisWait = false;
            this.inDeadlock = false;
        }

        // Entering THINKING clears hunger & wait state
        if (nextState === PHILOSOPHER_STATES.THINKING) {
            this.hungrySince = null;
            this.currentWaitStart = null;
            this.requestedFork = null;
            this.starving = false;
            this.inDeadlock = false;
        }

        this.state = nextState;
        this.lastStateChangeAt = simTime;

        if (prevState !== nextState || reason) {
            this.history.unshift({
                from: prevState,
                to: nextState,
                time: simTime,
                reason
            });
            if (this.history.length > 40) {
                this.history.length = 40;
            }
        }
    }

    /**
     * Closes an open waiting interval and adds it to cumulative waiting stats.
     */
    closeWaitPeriod(simTime) {
        if (this.currentWaitStart !== null && simTime >= this.currentWaitStart) {
            const waited = simTime - this.currentWaitStart;
            this.totalWaitingTime += waited;
            if (waited > this.maxSingleWait) {
                this.maxSingleWait = waited;
            }
        }
        this.currentWaitStart = null;
    }

    /**
     * Records a fork as held by this philosopher.
     */
    addHeldFork(forkId) {
        if (!this.heldForks.includes(forkId)) {
            this.heldForks.push(forkId);
        }
        if (this.requestedFork === forkId) {
            this.requestedFork = null;
        }
    }

    /**
     * Removes a fork from heldForks after release.
     */
    removeHeldFork(forkId) {
        const idx = this.heldForks.indexOf(forkId);
        if (idx !== -1) {
            this.heldForks.splice(idx, 1);
        }
    }

    /**
     * Returns current ongoing wait duration (0 if not waiting/blocked).
     */
    getCurrentWaitDuration(currentSimTime) {
        if (
            this.currentWaitStart !== null &&
            (this.state === PHILOSOPHER_STATES.WAITING || this.state === PHILOSOPHER_STATES.BLOCKED) &&
            currentSimTime >= this.currentWaitStart
        ) {
            return currentSimTime - this.currentWaitStart;
        }
        return 0;
    }

    /**
     * Returns total accumulated waiting time including any active wait.
     */
    getTotalWaitDuration(currentSimTime) {
        return this.totalWaitingTime + this.getCurrentWaitDuration(currentSimTime);
    }

    /**
     * Immutable UI snapshot.
     */
    toSnapshot(currentSimTime) {
        const currentWait = this.getCurrentWaitDuration(currentSimTime);
        const totalWait = this.getTotalWaitDuration(currentSimTime);
        const maxWait = Math.max(this.maxSingleWait, currentWait);

        return {
            id: this.id,
            label: this.label,
            state: this.state,
            leftForkId: this.leftForkId,
            rightForkId: this.rightForkId,
            leftNeighborId: this.leftNeighborId,
            rightNeighborId: this.rightNeighborId,
            heldForks: [...this.heldForks],
            requestedFork: this.requestedFork,
            mealsCompleted: this.mealsCompleted,
            currentWait,
            totalWait,
            maxWait,
            consecutiveFailedRequests: this.consecutiveFailedRequests,
            totalFailedRequests: this.totalFailedRequests,
            starving: this.starving,
            starvationWarnings: this.starvationWarnings,
            inDeadlock: this.inDeadlock,
            lastStateChangeAt: this.lastStateChangeAt,
            history: this.history.slice(0, 15)
        };
    }
}