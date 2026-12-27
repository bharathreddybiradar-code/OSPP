/**
 * waiter.js
 * Central Waiter (Arbitrator) solution:
 * Hungry philosophers ask a central waiter for permission before touching forks.
 * The waiter grants permission ONLY when BOTH neighboring forks are available,
 * reserving them together so partial allocation (Hold & Wait) never occurs.
 */

import { LOG_TYPES, PHILOSOPHER_STATES } from '../state.js';

export const waiterAlgorithm = {
    id: 'waiter',
    name: 'Central Waiter (Arbitrator)',
    shortName: 'Waiter',
    deadlockRisk: 'None (Eliminates Hold & Wait)',
    summary: 'A central waiter grants permission only when both neighboring forks can be reserved together.',
    howItWorks:
        'When hungry, a philosopher asks the waiter. If both neighboring forks are free, the waiter reserves and hands over both forks at once. Otherwise, the philosopher waits in the waiter queue holding zero forks. After eating, the waiter notifies eligible queued philosophers in FIFO order.',
    analogy:
        'Like a restaurant host who only seats a diner when both required utensils are clean and ready—nobody ever sits clutching one fork while blocking a neighbor.',
    strengths: [
        'Prevents deadlock by eliminating partial fork allocation (Hold & Wait).',
        'FIFO request queue improves fairness and reduces starvation risk.',
        'Non-adjacent philosophers still eat concurrently.'
    ],
    limitations: [
        'Requires a central coordinator (potential synchronization bottleneck in real large systems).'
    ],

    createContext() {
        return {
            pendingQueue: [],
            grantedCount: 0,
            delayedCount: 0,
            lastDecision: 'Waiter ready — no pending requests.'
        };
    },

    _tryGrant(engine, p, ctx, isRetry = false) {
        const left = engine.forks[p.leftForkId];
        const right = engine.forks[p.rightForkId];

        if (left.isAvailable && right.isAvailable) {
            // Remove from pending queue if present
            const idx = ctx.pendingQueue.indexOf(p.id);
            if (idx !== -1) ctx.pendingQueue.splice(idx, 1);

            engine.tryAllocateFork(p, p.leftForkId);
            engine.tryAllocateFork(p, p.rightForkId);
            ctx.grantedCount += 1;
            ctx.lastDecision = `Granted ${p.label} — reserved F${p.leftForkId} & F${p.rightForkId} together.`;

            engine.beginEating(p);
            engine.setEventNarrative(
                `Waiter granted ${p.label} both F${p.leftForkId} and F${p.rightForkId}; ${p.label} is Eating.`,
                `Both forks were free, so the waiter reserved them atomically without partial holding.`,
                `${p.label} will eat and then return both forks to the waiter.`
            );
            return true;
        }

        // Deny / delay request without allocating partial forks
        if (!ctx.pendingQueue.includes(p.id)) {
            ctx.pendingQueue.push(p.id);
        }
        ctx.delayedCount += 1;
        if (isRetry) {
            p.consecutiveFailedRequests += 1;
        }

        const busyForkId = !left.isAvailable ? left.id : right.id;
        const busyOwner = engine.forks[busyForkId].owner;
        ctx.lastDecision = `Delayed ${p.label} — F${busyForkId} is occupied by P${busyOwner}.`;

        engine.markWaiting(
            p,
            busyForkId,
            `Waiter delayed request: F${busyForkId} is held by P${busyOwner} (no partial allocation).`
        );
        engine.setEventNarrative(
            `Waiter delayed ${p.label}; ${p.label} entered Waiting holding 0 forks.`,
            `F${busyForkId} is currently held by P${busyOwner}, so the waiter refused partial allocation.`,
            `Waiter will notify ${p.label} as soon as both F${p.leftForkId} and F${p.rightForkId} become free.`
        );
        return false;
    },

    onBecomeHungry(engine, p, ctx) {
        p.transitionTo(PHILOSOPHER_STATES.HUNGRY, engine.simTime, 'Requested permission from Waiter');
        engine.log(
            LOG_TYPES.REQUEST,
            `${p.label} requested permission from Waiter for F${p.leftForkId} & F${p.rightForkId}.`,
            p.id,
            p.leftForkId
        );
        this._tryGrant(engine, p, ctx, false);
    },

    onRequestSecondFork() {
        // Waiter grants both forks atomically; no second-fork phase needed.
    },

    onRetryAcquire(engine, p, ctx) {
        if (p.state !== PHILOSOPHER_STATES.WAITING && p.state !== PHILOSOPHER_STATES.BLOCKED) {
            return;
        }
        this._tryGrant(engine, p, ctx, true);
    },

    onFinishEating(engine, p, ctx) {
        engine.releaseBothForks(p);
        engine.finishEatingAndThink(p);

        // Scan pending queue in FIFO order and wake eligible philosophers
        const notified = [];
        for (const wid of [...ctx.pendingQueue]) {
            const wp = engine.philosophers[wid];
            if (
                engine.forks[wp.leftForkId].isAvailable &&
                engine.forks[wp.rightForkId].isAvailable
            ) {
                engine.scheduleUniqueRetry(wid, engine.simTime + 1, `Waiter notifies ${wp.label} that both forks are free`);
                notified.push(wp.label);
            }
        }

        ctx.lastDecision =
            notified.length > 0
                ? `${p.label} finished; Waiter notified ${notified.join(', ')}.`
                : `${p.label} finished and returned F${p.leftForkId} & F${p.rightForkId}.`;

        engine.setEventNarrative(
            `${p.label} finished Eating and returned both forks to the Waiter.`,
            `Meal #${p.mealsCompleted} completed; F${p.leftForkId} and F${p.rightForkId} are free.`,
            notified.length > 0
                ? `Waiter scheduled permission check for ${notified.join(', ')}.`
                : `Waiter has ${ctx.pendingQueue.length} pending request(s).`
        );
    },

    getStatusSnapshot(ctx) {
        return {
            title: 'Central Waiter Status',
            summary: ctx.lastDecision,
            items: [
                { label: 'Deadlock Condition Broken', value: 'Hold & Wait (atomic dual-fork grant)' },
                {
                    label: 'Pending Queue (FIFO)',
                    value: ctx.pendingQueue.length
                        ? ctx.pendingQueue.map((id) => `P${id}`).join(' → ')
                        : 'Empty'
                },
                { label: 'Granted / Delayed Requests', value: `${ctx.grantedCount} granted / ${ctx.delayedCount} delayed` }
            ]
        };
    }
};