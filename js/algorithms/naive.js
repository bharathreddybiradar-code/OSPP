/**
 * naive.js
 * Classic unsynchronized (naive) Dining Philosophers strategy:
 * Every philosopher picks up their left fork first, then their right fork.
 * If all philosophers become hungry and grab their left fork together,
 * a circular wait forms and the system enters genuine deadlock.
 */

import { EVENT_TYPES, LOG_TYPES, PHILOSOPHER_STATES } from '../state.js';

export const naiveAlgorithm = {
    id: 'naive',
    name: 'Naive (Left Then Right)',
    shortName: 'Naive',
    deadlockRisk: 'High (Deadlock Prone)',
    summary: 'Every philosopher requests the left fork first, then the right fork.',
    howItWorks:
        'Each philosopher independently tries to grab their left fork. Once holding it, they request their right fork on the next step. If the right fork is busy, they keep holding the left fork and wait.',
    analogy:
        'Like five people at a round dinner table all reaching for the fork on their left at the same instant—nobody can grab a second fork, so everyone freezes.',
    strengths: [
        'Simple to understand and implement.',
        'Clearly demonstrates hold-and-wait and circular wait.'
    ],
    limitations: [
        'Cannot prevent deadlock when philosophers become hungry simultaneously.',
        'Holding one fork while waiting wastes a resource neighbors could use.'
    ],

    createContext() {
        return {
            lastRuleNote: 'All philosophers acquire left fork first, then right fork.'
        };
    },

    onBecomeHungry(engine, p, ctx) {
        p.transitionTo(PHILOSOPHER_STATES.HUNGRY, engine.simTime, 'Became hungry; requesting left fork');
        engine.log(LOG_TYPES.STATE, `${p.label} became Hungry and requests left fork F${p.leftForkId}.`, p.id, p.leftForkId);

        const res = engine.tryAllocateFork(p, p.leftForkId);
        if (res.ok) {
            ctx.lastRuleNote = `${p.label} acquired left fork F${p.leftForkId}; next requests right fork F${p.rightForkId}.`;
            engine.scheduleEvent(
                engine.simTime + 1,
                EVENT_TYPES.REQUEST_SECOND_FORK,
                p.id,
                `Request right fork F${p.rightForkId}`
            );
            engine.setEventNarrative(
                `${p.label} picked up left fork F${p.leftForkId}.`,
                `In the Naive algorithm, every philosopher always takes the left fork first.`,
                `${p.label} will try to pick up right fork F${p.rightForkId} next.`
            );
        } else {
            engine.markWaiting(p, p.leftForkId, `Left fork F${p.leftForkId} is occupied by P${engine.forks[p.leftForkId].owner}.`);
            ctx.lastRuleNote = `${p.label} is waiting for left fork F${p.leftForkId}.`;
            engine.setEventNarrative(
                `${p.label} could not get left fork F${p.leftForkId} and entered Waiting.`,
                `F${p.leftForkId} is currently held by P${engine.forks[p.leftForkId].owner} (mutual exclusion).`,
                `${p.label} will retry once F${p.leftForkId} is released.`
            );
        }
    },

    onRequestSecondFork(engine, p, ctx) {
        if (
            p.state === PHILOSOPHER_STATES.EATING ||
            p.state === PHILOSOPHER_STATES.THINKING ||
            !p.heldForks.includes(p.leftForkId)
        ) {
            return;
        }

        const res = engine.tryAllocateFork(p, p.rightForkId);
        if (res.ok) {
            ctx.lastRuleNote = `${p.label} acquired right fork F${p.rightForkId} and started eating.`;
            engine.beginEating(p);
            engine.setEventNarrative(
                `${p.label} acquired right fork F${p.rightForkId} and started Eating.`,
                `${p.label} now holds both F${p.leftForkId} and F${p.rightForkId}.`,
                `${p.label} will eat, then release both forks so neighbors can proceed.`
            );
        } else {
            const holder = engine.forks[p.rightForkId].owner;
            engine.markWaiting(
                p,
                p.rightForkId,
                `Holding F${p.leftForkId} while waiting for right fork F${p.rightForkId} (held by P${holder}).`
            );
            ctx.lastRuleNote = `${p.label} holds F${p.leftForkId} and waits for F${p.rightForkId} (Hold & Wait).`;
            engine.setEventNarrative(
                `${p.label} holds F${p.leftForkId} and is Waiting for right fork F${p.rightForkId}.`,
                `F${p.rightForkId} is held by P${holder}. Naive strategy does not drop F${p.leftForkId}.`,
                `If every philosopher holds their left fork and waits for their right fork, deadlock occurs.`
            );
        }
    },

    onRetryAcquire(engine, p, ctx) {
        if (p.state !== PHILOSOPHER_STATES.WAITING && p.state !== PHILOSOPHER_STATES.BLOCKED) {
            return;
        }
        if (p.heldForks.length === 0) {
            const res = engine.tryAllocateFork(p, p.leftForkId);
            if (res.ok) {
                engine.scheduleEvent(
                    engine.simTime + 1,
                    EVENT_TYPES.REQUEST_SECOND_FORK,
                    p.id,
                    `Request right fork F${p.rightForkId}`
                );
                ctx.lastRuleNote = `${p.label} retried and got left fork F${p.leftForkId}.`;
                engine.setEventNarrative(
                    `${p.label} retried and acquired left fork F${p.leftForkId}.`,
                    `F${p.leftForkId} became available after a neighbor finished eating.`,
                    `${p.label} will request right fork F${p.rightForkId} next.`
                );
            } else {
                p.consecutiveFailedRequests += 1;
                engine.markWaiting(p, p.leftForkId, `Retry failed; F${p.leftForkId} still occupied.`);
            }
        } else if (!p.heldForks.includes(p.rightForkId)) {
            this.onRequestSecondFork(engine, p, ctx);
            if (p.state !== PHILOSOPHER_STATES.EATING) {
                p.consecutiveFailedRequests += 1;
            }
        }
    },

    onFinishEating(engine, p, ctx) {
        const waiters = engine.releaseBothForks(p);
        engine.finishEatingAndThink(p);
        ctx.lastRuleNote = `${p.label} finished meal #${p.mealsCompleted} and released F${p.leftForkId} & F${p.rightForkId}.`;

        for (const wid of waiters) {
            engine.scheduleUniqueRetry(wid, engine.simTime + 1, `Retry fork acquisition after ${p.label} released forks`);
        }

        engine.setEventNarrative(
            `${p.label} finished Eating (meal #${p.mealsCompleted}) and returned to Thinking.`,
            `Both F${p.leftForkId} and F${p.rightForkId} were released.`,
            waiters.length > 0
                ? `Waiting philosopher(s) ${waiters.map((id) => `P${id}`).join(', ')} will retry acquiring forks.`
                : `Forks F${p.leftForkId} and F${p.rightForkId} are now free for neighbors.`
        );
    },

    getStatusSnapshot(ctx, philosophers) {
        const partialHolders = philosophers
            .filter((p) => p.heldForks.length === 1)
            .map((p) => `${p.label} (holds F${p.heldForks[0]})`);
        return {
            title: 'Naive Acquisition Status',
            summary: ctx.lastRuleNote,
            items: [
                { label: 'Acquisition Order', value: 'Always Left Fork → Right Fork' },
                { label: 'Deadlock Protection', value: 'None (allows Circular Wait)' },
                {
                    label: 'Partial Fork Holders',
                    value: partialHolders.length ? partialHolders.join(', ') : 'None'
                }
            ]
        };
    }
};