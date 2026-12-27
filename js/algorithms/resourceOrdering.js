/**
 * resourceOrdering.js
 * Dijkstra's Resource Hierarchy (Resource Ordering) solution:
 * Every fork has a numeric ID (0 .. N-1). Every philosopher must acquire
 * the lower-numbered neighboring fork first, and the higher-numbered fork second.
 * Because requests strictly increase in ID, a circular wait cycle is impossible.
 */

import { EVENT_TYPES, LOG_TYPES, PHILOSOPHER_STATES } from '../state.js';

function getOrderedForks(p) {
    const first = Math.min(p.leftForkId, p.rightForkId);
    const second = Math.max(p.leftForkId, p.rightForkId);
    return { first, second };
}

export const resourceOrderingAlgorithm = {
    id: 'resourceOrdering',
    name: 'Resource Ordering (Hierarchy)',
    shortName: 'Resource Ordering',
    deadlockRisk: 'None (Breaks Circular Wait)',
    summary: 'Every philosopher requests their lower-numbered fork first and higher-numbered fork second.',
    howItWorks:
        'Forks are numbered F0 to F(N-1). Every philosopher picks up min(left, right) first and max(left, right) second. For the last philosopher P(N-1), F0 < F(N-1), so they reach for F0 first instead of F(N-1), breaking symmetry and making a dependency cycle mathematically impossible.',
    analogy:
        'Like numbering shared tools 1 to 5 and requiring every worker to always pick up the smaller-numbered tool first—no closed ring of workers waiting on each other can ever form.',
    strengths: [
        'Completely prevents circular-wait deadlock with zero central coordinator.',
        'Allows non-adjacent philosophers to eat concurrently.'
    ],
    limitations: [
        'Requires a globally agreed numbering of all shared resources.',
        'Does not strictly guarantee fairness against starvation under skewed timing.'
    ],

    createContext() {
        return {
            lastRuleNote: 'Global rule: acquire min(left, right) first, then max(left, right).'
        };
    },

    onBecomeHungry(engine, p, ctx) {
        const { first, second } = getOrderedForks(p);
        p.transitionTo(
            PHILOSOPHER_STATES.HUNGRY,
            engine.simTime,
            `Became hungry; ordered plan F${first} → F${second}`
        );
        engine.log(
            LOG_TYPES.STATE,
            `${p.label} became Hungry (order: F${first} then F${second}).`,
            p.id,
            first
        );

        const res = engine.tryAllocateFork(p, first);
        if (res.ok) {
            ctx.lastRuleNote = `${p.label} acquired lower-ID fork F${first}; next requests F${second}.`;
            engine.scheduleEvent(
                engine.simTime + 1,
                EVENT_TYPES.REQUEST_SECOND_FORK,
                p.id,
                `Request higher-ID fork F${second}`
            );
            engine.setEventNarrative(
                `${p.label} acquired lower-numbered fork F${first}.`,
                `Resource Ordering requires F${first} before F${second} (${first} < ${second}).`,
                `${p.label} will request F${second} on the next step.`
            );
        } else {
            const holder = engine.forks[first].owner;
            engine.markWaiting(
                p,
                first,
                `Lower-ID fork F${first} is held by P${holder}; waiting without holding F${second}.`
            );
            ctx.lastRuleNote = `${p.label} waits for F${first} while leaving F${second} free for neighbors.`;
            engine.setEventNarrative(
                `${p.label} is Waiting for lower-numbered fork F${first}.`,
                `F${first} is held by P${holder}. Because ${p.label} did not grab F${second} first, F${second} stays free.`,
                `Circular wait cannot form because every wait edge points toward a higher-ID resource.`
            );
        }
    },

    onRequestSecondFork(engine, p, ctx) {
        const { first, second } = getOrderedForks(p);
        if (
            p.state === PHILOSOPHER_STATES.EATING ||
            p.state === PHILOSOPHER_STATES.THINKING ||
            !p.heldForks.includes(first)
        ) {
            return;
        }

        const res = engine.tryAllocateFork(p, second);
        if (res.ok) {
            ctx.lastRuleNote = `${p.label} acquired higher-ID fork F${second} and started eating.`;
            engine.beginEating(p);
            engine.setEventNarrative(
                `${p.label} acquired higher-numbered fork F${second} and started Eating.`,
                `${p.label} followed order F${first} → F${second} and holds both forks safely.`,
                `${p.label} will release both forks after eating.`
            );
        } else {
            const holder = engine.forks[second].owner;
            engine.markWaiting(
                p,
                second,
                `Holds F${first}; waiting for higher-ID fork F${second} (held by P${holder}).`
            );
            ctx.lastRuleNote = `${p.label} holds F${first} and waits for F${second}.`;
            engine.setEventNarrative(
                `${p.label} holds F${first} and is Waiting for F${second}.`,
                `P${holder} currently holds F${second}. Because P${holder} can only wait for an even higher fork (never a lower one), P${holder} will finish and release F${second}.`,
                `${p.label} will retry F${second} once P${holder} releases it.`
            );
        }
    },

    onRetryAcquire(engine, p, ctx) {
        if (p.state !== PHILOSOPHER_STATES.WAITING && p.state !== PHILOSOPHER_STATES.BLOCKED) {
            return;
        }
        const { first, second } = getOrderedForks(p);
        if (!p.heldForks.includes(first)) {
            const res = engine.tryAllocateFork(p, first);
            if (res.ok) {
                engine.scheduleEvent(
                    engine.simTime + 1,
                    EVENT_TYPES.REQUEST_SECOND_FORK,
                    p.id,
                    `Request higher-ID fork F${second}`
                );
                ctx.lastRuleNote = `${p.label} acquired F${first} on retry; next requests F${second}.`;
                engine.setEventNarrative(
                    `${p.label} retried and acquired lower-ID fork F${first}.`,
                    `F${first} is now free.`,
                    `${p.label} will request higher-ID fork F${second} next.`
                );
            } else {
                p.consecutiveFailedRequests += 1;
                engine.markWaiting(p, first, `Retry failed; F${first} still busy.`);
            }
        } else if (!p.heldForks.includes(second)) {
            this.onRequestSecondFork(engine, p, ctx);
            if (p.state !== PHILOSOPHER_STATES.EATING) {
                p.consecutiveFailedRequests += 1;
            }
        }
    },

    onFinishEating(engine, p, ctx) {
        const waiters = engine.releaseBothForks(p);
        engine.finishEatingAndThink(p);
        ctx.lastRuleNote = `${p.label} completed meal #${p.mealsCompleted} and released both forks.`;

        for (const wid of waiters) {
            engine.scheduleUniqueRetry(wid, engine.simTime + 1, `Retry ordered acquisition after ${p.label} released forks`);
        }

        engine.setEventNarrative(
            `${p.label} finished Eating and released F${p.leftForkId} and F${p.rightForkId}.`,
            `Neighbors waiting on these forks are now eligible to proceed.`,
            waiters.length > 0
                ? `Waking ${waiters.map((id) => `P${id}`).join(', ')} to retry.`
                : `Both forks are available on the table.`
        );
    },

    getStatusSnapshot(ctx, philosophers) {
        const orderList = philosophers
            .map((p) => {
                const { first, second } = getOrderedForks(p);
                return `${p.label}: F${first}→F${second}`;
            })
            .join(' | ');
        return {
            title: 'Resource Ordering Status',
            summary: ctx.lastRuleNote,
            items: [
                { label: 'Deadlock Condition Broken', value: 'Circular Wait (strict ID hierarchy)' },
                { label: 'Acquisition Plan', value: orderList }
            ]
        };
    }
};