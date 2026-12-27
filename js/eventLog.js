/**
 * eventLog.js
 * Maintains a chronological log of actual simulation events with filtering
 * by philosopher and event type. Never fabricates entries.
 */

export class EventLog {
    constructor(maxEntries = 400) {
        this.maxEntries = maxEntries;
        this.entries = [];
        this.nextId = 1;
    }

    add({ simTime, type, philosopherId = null, forkId = null, message }) {
        const entry = {
            id: this.nextId++,
            simTime,
            type,
            philosopherId,
            forkId,
            message
        };
        // Keep newest first so the latest execution event is immediately visible
        this.entries.unshift(entry);
        if (this.entries.length > this.maxEntries) {
            this.entries.length = this.maxEntries;
        }
        return entry;
    }

    clear() {
        this.entries = [];
        this.nextId = 1;
    }

    getFiltered({ philosopherFilter = 'all', typeFilter = 'all' } = {}) {
        return this.entries.filter((item) => {
            if (philosopherFilter !== 'all') {
                const targetId = Number(philosopherFilter);
                if (item.philosopherId !== targetId) return false;
            }
            if (typeFilter !== 'all' && item.type !== typeFilter) {
                return false;
            }
            return true;
        });
    }

    getAll() {
        return [...this.entries];
    }
}