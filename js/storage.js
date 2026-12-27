/**
 * storage.js
 * Saves and retrieves actual simulation run results in browser localStorage
 * for the Algorithm Comparison table. Gracefully falls back to in-memory
 * storage if localStorage is unavailable.
 */

const STORAGE_KEY = 'dp_os_sim_comparison_runs_v1';
let memoryFallback = [];

function isStorageAvailable() {
    try {
        const testKey = '__dp_test__';
        window.localStorage.setItem(testKey, '1');
        window.localStorage.removeItem(testKey);
        return true;
    } catch {
        return false;
    }
}

export function loadComparisonRuns() {
    if (!isStorageAvailable()) {
        return [...memoryFallback];
    }
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveComparisonRun(runRecord) {
    const runs = loadComparisonRuns();
    // Replace existing record for same (algorithm, philosopherCount, mode, source)
    // or prepend new record, keeping up to 25 runs.
    const filtered = runs.filter(
        (r) =>
            !(
                r.algorithm === runRecord.algorithm &&
                r.philosopherCount === runRecord.philosopherCount &&
                r.mode === runRecord.mode &&
                r.source === runRecord.source
            )
    );
    const updated = [runRecord, ...filtered].slice(0, 25);

    if (!isStorageAvailable()) {
        memoryFallback = updated;
        return updated;
    }
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
        memoryFallback = updated;
    }
    return updated;
}

export function clearComparisonRuns() {
    memoryFallback = [];
    if (isStorageAvailable()) {
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch {
            // ignore quota/privacy errors
        }
    }
    return [];
}