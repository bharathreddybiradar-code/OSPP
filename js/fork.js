/**
 * fork.js
 * Represents a single shared fork resource placed between two adjacent philosophers.
 * Strictly enforces mutual exclusion: a fork can have at most one owner at any moment.
 */

export class Fork {
    /**
     * @param {number} id - Zero-based fork index (0 .. N-1)
     * @param {number} totalCount - Total philosophers/forks at the table
     */
    constructor(id, totalCount) {
        this.id = id;
        this.label = `F${id}`;
        this.totalCount = totalCount;

        // Fork i sits between philosopher (i - 1 + N) % N (left neighbor of fork)
        // and philosopher i (right neighbor of fork).
        // Philosopher i has leftFork = i and rightFork = (i + 1) % N.
        this.adjacentPhilosophers = [
            (id - 1 + totalCount) % totalCount,
            id
        ];

        this.owner = null;          // philosopher id or null
        this.allocatedAt = null;    // simulation tick when acquired
        this.totalAllocatedTime = 0;
        this.allocationCount = 0;
        this.releaseCount = 0;
        this.failedRequestCount = 0;
        this.requestedBy = [];      // philosopher ids currently waiting for this fork
        this.lastOwner = null;
    }

    get isAvailable() {
        return this.owner === null;
    }

    /**
     * Verifies whether a philosopher is physically adjacent to this fork.
     */
    isAdjacentTo(philosopherId) {
        return this.adjacentPhilosophers.includes(philosopherId);
    }

    /**
     * Attempts to allocate this fork to philosopherId at simTime.
     * Prevents duplicate or invalid simultaneous ownership.
     * @returns {{ ok: boolean, reason: string }}
     */
    allocate(philosopherId, simTime) {
        if (!Number.isInteger(philosopherId) || philosopherId < 0 || philosopherId >= this.totalCount) {
            return { ok: false, reason: `Invalid philosopher ID (${philosopherId}).` };
        }
        if (!this.isAdjacentTo(philosopherId)) {
            return {
                ok: false,
                reason: `P${philosopherId} is not adjacent to ${this.label}.`
            };
        }
        if (this.owner === philosopherId) {
            return {
                ok: false,
                reason: `P${philosopherId} already holds ${this.label}.`
            };
        }
        if (this.owner !== null) {
            this.failedRequestCount += 1;
            this.addRequester(philosopherId);
            return {
                ok: false,
                reason: `${this.label} is currently held by P${this.owner}.`
            };
        }

        this.owner = philosopherId;
        this.allocatedAt = simTime;
        this.allocationCount += 1;
        this.removeRequester(philosopherId);
        return { ok: true, reason: `Allocated ${this.label} to P${philosopherId}.` };
    }

    /**
     * Releases this fork from philosopherId at simTime.
     * Validates ownership so a philosopher can never release another's fork.
     */
    release(philosopherId, simTime) {
        if (this.owner === null) {
            return { ok: false, reason: `${this.label} is already free.` };
        }
        if (this.owner !== philosopherId) {
            return {
                ok: false,
                reason: `P${philosopherId} cannot release ${this.label}; held by P${this.owner}.`
            };
        }

        if (this.allocatedAt !== null && simTime >= this.allocatedAt) {
            this.totalAllocatedTime += (simTime - this.allocatedAt);
        }
        this.lastOwner = philosopherId;
        this.owner = null;
        this.allocatedAt = null;
        this.releaseCount += 1;
        return { ok: true, reason: `Released ${this.label} from P${philosopherId}.` };
    }

    addRequester(philosopherId) {
        if (!this.requestedBy.includes(philosopherId)) {
            this.requestedBy.push(philosopherId);
        }
    }

    removeRequester(philosopherId) {
        const idx = this.requestedBy.indexOf(philosopherId);
        if (idx !== -1) {
            this.requestedBy.splice(idx, 1);
        }
    }

    /**
     * Returns total busy time including any ongoing hold up to currentSimTime.
     */
    getBusyDuration(currentSimTime) {
        let busy = this.totalAllocatedTime;
        if (this.owner !== null && this.allocatedAt !== null && currentSimTime >= this.allocatedAt) {
            busy += (currentSimTime - this.allocatedAt);
        }
        return busy;
    }

    /**
     * Snapshot for UI rendering without exposing direct mutation.
     */
    toSnapshot(currentSimTime) {
        return {
            id: this.id,
            label: this.label,
            adjacentPhilosophers: [...this.adjacentPhilosophers],
            owner: this.owner,
            isAvailable: this.isAvailable,
            allocatedAt: this.allocatedAt,
            requestedBy: [...this.requestedBy],
            allocationCount: this.allocationCount,
            releaseCount: this.releaseCount,
            failedRequestCount: this.failedRequestCount,
            busyDuration: this.getBusyDuration(currentSimTime)
        };
    }
}