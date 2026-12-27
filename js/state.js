/**
 * state.js
 * Central named constants, philosopher states, event types, algorithms,
 * and shared configuration limits. Keeps string values consistent everywhere.
 */

export const PHILOSOPHER_STATES = Object.freeze({
    THINKING: 'THINKING',
    HUNGRY: 'HUNGRY',
    WAITING: 'WAITING',
    EATING: 'EATING',
    BLOCKED: 'BLOCKED'
});

export const VALID_TRANSITIONS = Object.freeze({
    [PHILOSOPHER_STATES.THINKING]: [PHILOSOPHER_STATES.HUNGRY],
    [PHILOSOPHER_STATES.HUNGRY]: [
        PHILOSOPHER_STATES.EATING,
        PHILOSOPHER_STATES.WAITING,
        PHILOSOPHER_STATES.BLOCKED
    ],
    [PHILOSOPHER_STATES.WAITING]: [
        PHILOSOPHER_STATES.EATING,
        PHILOSOPHER_STATES.WAITING,
        PHILOSOPHER_STATES.BLOCKED
    ],
    [PHILOSOPHER_STATES.BLOCKED]: [
        PHILOSOPHER_STATES.EATING,
        PHILOSOPHER_STATES.WAITING,
        PHILOSOPHER_STATES.BLOCKED
    ],
    [PHILOSOPHER_STATES.EATING]: [PHILOSOPHER_STATES.THINKING]
});

export const SIM_STATUS = Object.freeze({
    READY: 'READY',
    RUNNING: 'RUNNING',
    PAUSED: 'PAUSED',
    DEADLOCK: 'DEADLOCK',
    COMPLETED: 'COMPLETED'
});

export const EVENT_TYPES = Object.freeze({
    BECOME_HUNGRY: 'BECOME_HUNGRY',
    REQUEST_SECOND_FORK: 'REQUEST_SECOND_FORK',
    RETRY_ACQUIRE: 'RETRY_ACQUIRE',
    FINISH_EATING: 'FINISH_EATING'
});

export const LOG_TYPES = Object.freeze({
    STATE: 'STATE',
    REQUEST: 'REQUEST',
    ALLOCATE: 'ALLOCATE',
    RELEASE: 'RELEASE',
    WAIT: 'WAIT',
    EAT: 'EAT',
    DEADLOCK: 'DEADLOCK',
    STARVATION: 'STARVATION',
    SYSTEM: 'SYSTEM'
});

export const ALGORITHMS = Object.freeze({
    NAIVE: 'naive',
    RESOURCE_ORDERING: 'resourceOrdering',
    WAITER: 'waiter',
    SEMAPHORE: 'semaphore',
    MONITOR: 'monitor'
});

export const SIM_MODES = Object.freeze({
    DETERMINISTIC: 'deterministic',
    RANDOM: 'random',
    DEADLOCK_DEMO: 'deadlock-demo',
    STARVATION_DEMO: 'starvation-demo'
});

export const SPEED_PRESETS = Object.freeze({
    slow: { label: 'Slow', delayMs: 1150 },
    normal: { label: 'Normal', delayMs: 550 },
    fast: { label: 'Fast', delayMs: 180 }
});

export const CONFIG_LIMITS = Object.freeze({
    MIN_PHILOSOPHERS: 2,
    MAX_PHILOSOPHERS: 10,
    DEFAULT_PHILOSOPHERS: 5,
    MIN_STARVATION_THRESHOLD: 4,
    MAX_STARVATION_THRESHOLD: 50,
    DEFAULT_STARVATION_THRESHOLD: 12,
    DEFAULT_SEED: 202605
});

export const STATE_META = Object.freeze({
    [PHILOSOPHER_STATES.THINKING]: {
        label: 'Thinking',
        symbol: '○',
        shortDesc: 'Working independently (non-critical section). Needs no forks.',
        color: '#2563eb',
        softBg: '#eff6ff',
        border: '#93c5fd'
    },
    [PHILOSOPHER_STATES.HUNGRY]: {
        label: 'Hungry',
        symbol: '▲',
        shortDesc: 'Ready to eat and requesting shared forks.',
        color: '#ea580c',
        softBg: '#fff7ed',
        border: '#fdba74'
    },
    [PHILOSOPHER_STATES.WAITING]: {
        label: 'Waiting',
        symbol: '◷',
        shortDesc: 'Paused because at least one needed fork is currently occupied.',
        color: '#ca8a04',
        softBg: '#fefce8',
        border: '#fde047'
    },
    [PHILOSOPHER_STATES.EATING]: {
        label: 'Eating',
        symbol: '●',
        shortDesc: 'Holding both neighboring forks (critical section).',
        color: '#16a34a',
        softBg: '#f0fdf4',
        border: '#86efac'
    },
    [PHILOSOPHER_STATES.BLOCKED]: {
        label: 'Blocked',
        symbol: '✕',
        shortDesc: 'Blocked on a synchronization lock or caught in deadlock.',
        color: '#dc2626',
        softBg: '#fef2f2',
        border: '#fca5a5'
    }
});

/**
 * Validates user-supplied philosopher count.
 * Returns { valid, value, error }.
 */
export function validatePhilosopherCount(raw) {
    const num = Number(raw);
    if (!Number.isInteger(num)) {
        return {
            valid: false,
            value: CONFIG_LIMITS.DEFAULT_PHILOSOPHERS,
            error: 'Philosopher count must be a whole number.'
        };
    }
    if (num < CONFIG_LIMITS.MIN_PHILOSOPHERS || num > CONFIG_LIMITS.MAX_PHILOSOPHERS) {
        return {
            valid: false,
            value: Math.min(Math.max(num, CONFIG_LIMITS.MIN_PHILOSOPHERS), CONFIG_LIMITS.MAX_PHILOSOPHERS),
            error: `Choose between ${CONFIG_LIMITS.MIN_PHILOSOPHERS} and ${CONFIG_LIMITS.MAX_PHILOSOPHERS} philosophers.`
        };
    }
    return { valid: true, value: num, error: null };
}

/**
 * Validates starvation warning threshold (in simulation ticks).
 */
export function validateStarvationThreshold(raw) {
    const num = Number(raw);
    if (!Number.isInteger(num) || num < CONFIG_LIMITS.MIN_STARVATION_THRESHOLD || num > CONFIG_LIMITS.MAX_STARVATION_THRESHOLD) {
        return {
            valid: false,
            value: CONFIG_LIMITS.DEFAULT_STARVATION_THRESHOLD,
            error: `Starvation threshold must be between ${CONFIG_LIMITS.MIN_STARVATION_THRESHOLD} and ${CONFIG_LIMITS.MAX_STARVATION_THRESHOLD} ticks.`
        };
    }
    return { valid: true, value: num, error: null };
}

/**
 * Deterministic seeded PRNG (Mulberry32) so repeatable scenarios
 * always produce the exact same event sequence.
 */
export function createSeededRng(seed = CONFIG_LIMITS.DEFAULT_SEED) {
    let state = seed >>> 0;
    return function nextRandom() {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}