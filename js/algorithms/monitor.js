/**
 * monitor.js
 * Hoare/Tanenbaum Monitor Solution:
 * Encapsulates philosopher states and condition variables inside a single
 * monitor object. A philosopher enters EATING only when test(i) confirms
 * both immediate neighbors are NOT eating (and both forks are free).
 * On putdown(i), the monitor immediately re-tests both neighbors and
 * signals their condition variables if they can now eat.
 */

import { LOG_TYPES, PHILOSOPHER_STATES } from '../state.js';

export const monitorAlgorithm = {
    id: 'monitor',
    name: 'Monitor (Condition Variables)',
    shortName: 'Monitor',
    deadlockRisk: 'None (Centralized State & Conditions)',
    summary: 'Centralized monitor tracks philosopher states and uses condition wait/signal checks.',
    howItWorks:
        'Inside the monitor, pickup(i) marks Pi as HUNGRY and calls test(i), which checks that neither neighbor is EATING. If true, Pi gets both forks and eats; otherwise Pi waits on condition self[i]. When putdown(i) finishes, the monitor calls test() on both neighbors and signals them.',
    analogy:
        'Like a single air-traffic control board tracking every plane: a philosopher only gets cleared for takeoff when both adjacent lanes are confirmed clear, and landing immediately checks both neighbors.',
    strengths: [
        'Clean, high-level abstraction encapsulating state and synchronization together.',
        'Zero deadlock and maximum concurrency for non-adjacent philosophers.',
        'Re-checks live state on wakeup, avoiding stale-state grants.'
    ],
    limitations: [
        'Still requires starvation care if neighbors continuously alternate eating.'
    ],

    createContext(philosophers) {
        return {
            monitorStates: philosophers.map(() => PHILOSOPHER_STATES.THINKING),
            conditions: philosophers.map((p) => ({
                id: p.id,
                waiting: false,
                signals: 0
            })),
            totalChecks: 0,
            totalGrants: 0,
            totalSignals: 0,
            lastOperation: 'Monitor initialized — all states THINKING.'
        };
    },

    _test(engine, pid, ctx) {
        const p = engine.philosophers[pid];
        const leftN = p.leftNeighborId;
        const rightN = p.rightNeighborId;
        ctx.totalChecks += 1;

        const neighborsNotEating =
            ctx.monitorStates[leftN] !== PHILOSOPHER_STATES.EATING &&
            ctx.monitorStates[rightN] !== PHILOSOPHER_STATES.EATING;

        const forksFree =
            engine.forks[p.leftForkId].isAvailable &&
            engine.forks[p.rightForkId].isAvailable;

        if (
            ctx.monitorStates[pid] === PHILOSOPHER_STATES.HUNGRY &&
            neighborsNotEating &&
            forksFree
        ) {
            ctx.monitorStates[pid] = PHILOSOPHER_STATES.EATING;
            ctx.conditions[pid].waiting = false;
            ctx.conditions[pid].signals += 1;
            ctx.totalGrants += 1;
            ctx.totalSignals += 1;

            engine.tryAllocateFork(p, p.leftForkId);
            engine.tryAllocateFork(p, p.rightForkId);
            engine.beginEating(p);

            ctx.lastOperation = `Monitor test(${p.label}) PASSED → signaled self[${pid}], granted F${p.leftForkId} & F${p.rightForkId}.`;
            engine.log(
                LOG_TYPES.ALLOCATE,
                `Monitor test(${p.label}) passed (P${leftN} & P${rightN} not eating) → condition self[${pid}] signaled.`,
                pid,
                p.leftForkId
            );
            return true;
        }
        return false;
    },

    onBecomeHungry(engine, p, ctx) {
        p.transitionTo(PHILOSOPHER_STATES.HUNGRY, engine.simTime, 'Entered Monitor.pickup()');
        ctx.monitorStates[p.id] = PHILOSOPHER_STATES.HUNGRY;
        engine.log(
            LOG_TYPES.REQUEST,
            `${p.label} called Monitor.pickup(${p.id}) → checking neighbors P${p.leftNeighborId} & P${p.rightNeighborId}.`,
            p.id,
            null
        );

        const granted = this._test(engine, p.id, ctx);
        if (granted) {
            engine.setEventNarrative(
                `Monitor.pickup(${p.label}) passed test() and started Eating.`,
                `Neither neighbor (P${p.leftNeighborId}, P${p.rightNeighborId}) was eating, so both forks were assigned atomically.`,
                `When ${p.label} finishes, Monitor.putdown() will re-test both neighbors.`
            );
        } else {
            ctx.conditions[p.id].waiting = true;
            const busyFork = !engine.forks[p.leftForkId].isAvailable ? p.leftForkId : p.rightForkId;
            ctx.lastOperation = `Monitor test(${p.label}) FAILED → ${p.label} waiting on condition self[${p.id}].`;
            engine.markWaiting(
                p,
                busyFork,
                `Waiting on monitor condition self[${p.id}] because a neighbor is eating.`
            );
            engine.setEventNarrative(
                `${p.label} entered condition wait self[${p.id}] inside the Monitor.`,
                `At least one neighbor (P${p.leftNeighborId} or P${p.rightNeighborId}) is currently Eating.`,
                `${p.label} holds 0 forks and will be signaled when that neighbor calls putdown().`
            );
        }
    },

    onRequestSecondFork() {
        // Monitor grants both forks together inside test().
    },

    onRetryAcquire(engine, p, ctx) {
        if (ctx.monitorStates[p.id] !== PHILOSOPHER_STATES.HUNGRY) {
            return;
        }
        const granted = this._test(engine, p.id, ctx);
        if (granted) {
            engine.setEventNarrative(
                `Monitor signaled condition self[${p.id}]; ${p.label} started Eating.`,
                `Re-testing live monitor state confirmed both neighbors are now not eating.`,
                `${p.label} holds F${p.leftForkId} & F${p.rightForkId} and will release them on putdown().`
            );
        } else {
            p.consecutiveFailedRequests += 1;
            ctx.conditions[p.id].waiting = true;
            const busyFork = !engine.forks[p.leftForkId].isAvailable ? p.leftForkId : p.rightForkId;
            engine.markWaiting(
                p,
                busyFork,
                `Monitor re-check failed; neighbor still eating (condition self[${p.id}] still waiting).`
            );
        }
    },

    onFinishEating(engine, p, ctx) {
        engine.releaseBothForks(p);
        ctx.monitorStates[p.id] = PHILOSOPHER_STATES.THINKING;
        engine.finishEatingAndThink(p);

        // Deduplicate neighbors (important for N=2 where leftNeighbor === rightNeighbor)
        const neighbors = [...new Set([p.leftNeighborId, p.rightNeighborId])];
        const signaled = [];
        for (const nid of neighbors) {
            if (ctx.monitorStates[nid] === PHILOSOPHER_STATES.HUNGRY) {
                engine.scheduleUniqueRetry(nid, engine.simTime + 1, `Monitor putdown(${p.label}) triggers test(P${nid})`);
                signaled.push(`P${nid}`);
            }
        }

        ctx.lastOperation =
            signaled.length > 0
                ? `Monitor.putdown(${p.label}) scheduled test() for ${signaled.join(' & ')}.`
                : `Monitor.putdown(${p.label}) set state to THINKING.`;

        engine.setEventNarrative(
            `${p.label} called Monitor.putdown() and returned to Thinking.`,
            `Both F${p.leftForkId} & F${p.rightForkId} were released inside the monitor.`,
            signaled.length > 0
                ? `Monitor will re-test hungry neighbor(s): ${signaled.join(', ')}.`
                : `No adjacent neighbors are currently waiting.`
        );
    },

    getStatusSnapshot(ctx) {
        const waitingConds = ctx.conditions
            .filter((c) => c.waiting)
            .map((c) => `self[${c.id}] (P${c.id})`);
        return {
            title: 'Monitor Synchronization Status',
            summary: ctx.lastOperation,
            items: [
                { label: 'Deadlock Condition Broken', value: 'Hold & Wait + Circular Wait' },
                {
                    label: 'Waiting Condition Variables',
                    value: waitingConds.length ? waitingConds.join(', ') : 'None'
                },
                {
                    label: 'Checks / Grants / Signals',
                    value: `${ctx.totalChecks} checks • ${ctx.totalGrants} grants • ${ctx.totalSignals} signals`
                }
            ]
        };
    }
};