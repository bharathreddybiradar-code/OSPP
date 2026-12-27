/**
 * semaphore.js
 * Event-driven Semaphore Behavior Simulation:
 * Models a binary semaphore (value 0 or 1) for each shared fork plus a
 * counting "room" semaphore initialized to (N - 1) to prevent circular deadlock.
 *
 * Educational note: Browser JavaScript runs on a single thread and does NOT
 * create real OS kernel semaphores; this module faithfully simulates
 * wait(P) and signal(V) semantics inside the discrete-event engine.
 */

import { EVENT_TYPES, LOG_TYPES, PHILOSOPHER_STATES } from '../state.js';

export const semaphoreAlgorithm = {
    id: 'semaphore',
    name: 'Semaphore Behavior Simulation',
    shortName: 'Semaphore',
    deadlockRisk: 'None (Room Limit N-1 + Binary Fork Locks)',
    summary: 'Simulates binary semaphores for each fork and a counting room semaphore (N-1) with wait/signal.',
    howItWorks:
        'Each fork has a binary semaphore (1 = free, 0 = locked). A counting room semaphore initialized to N-1 ensures at most N-1 philosophers can attempt grabbing forks at once. Philosophers call wait(room), wait(leftFork), wait(rightFork), eat, then signal() all three.',
    analogy:
        'Like giving out only 4 dining-room passes for 5 chairs (so at least one fork stays uncontested) while each fork has its own single-key lock.',
    strengths: [
        'Classic OS synchronization primitive modeling wait(P) and signal(V).',
        'Guarantees mutual exclusion on every fork and prevents circular wait.'
    ],
    limitations: [
        'Requires careful ordering of wait/signal calls to avoid bugs.',
        'In real OS kernels, misused semaphores are harder to debug than monitors.'
    ],

    createContext(philosophers, forks) {
        const n = philosophers.length;
        const maxRoom = Math.max(1, n - 1);
        return {
            roomSem: {
                name: 'Room',
                value: maxRoom,
                max: maxRoom,
                queue: [],
                waits: 0,
                signals: 0
            },
            forkSems: forks.map((f) => ({
                id: f.id,
                name: `S_F${f.id}`,
                value: 1,
                queue: [],
                waits: 0,
                signals: 0
            })),
            inRoom: new Set(),
            totalWaitOps: 0,
            totalSignalOps: 0,
            lastOp: `Initialized Room=${maxRoom} and ${n} binary fork semaphores (value=1).`
        };
    },

    _tryEnterRoom(engine, p, ctx) {
        const room = ctx.roomSem;
        room.waits += 1;
        ctx.totalWaitOps += 1;

        if (room.value > 0) {
            room.value -= 1;
            ctx.inRoom.add(p.id);
            const qIdx = room.queue.indexOf(p.id);
            if (qIdx !== -1) room.queue.splice(qIdx, 1);
            engine.log(
                LOG_TYPES.REQUEST,
                `${p.label} executed wait(Room) → permitted (Room=${room.value}/${room.max}).`,
                p.id,
                null
            );
            return true;
        }

        if (!room.queue.includes(p.id)) {
            room.queue.push(p.id);
        }
        ctx.lastOp = `wait(Room) blocked ${p.label} (Room=0).`;
        engine.markBlocked(
            p,
            p.leftForkId,
            `Blocked on wait(Room): already ${room.max} philosopher(s) competing for forks.`
        );
        engine.setEventNarrative(
            `${p.label} executed wait(Room) and was Blocked.`,
            `Room semaphore is 0 (at most ${room.max} philosophers may pick up forks simultaneously).`,
            `Blocking ${p.label} here guarantees at least one philosopher in the room can get both forks.`
        );
        return false;
    },

    _tryWaitFork(engine, p, forkId, ctx, isSecond) {
        const sem = ctx.forkSems[forkId];
        sem.waits += 1;
        ctx.totalWaitOps += 1;

        if (sem.value === 1 && engine.forks[forkId].isAvailable) {
            const alloc = engine.tryAllocateFork(p, forkId);
            if (alloc.ok) {
                sem.value = 0;
                const qIdx = sem.queue.indexOf(p.id);
                if (qIdx !== -1) sem.queue.splice(qIdx, 1);

                ctx.lastOp = `wait(${sem.name}) succeeded for ${p.label} (${sem.name}=0).`;
                engine.log(
                    LOG_TYPES.ALLOCATE,
                    `${p.label} wait(${sem.name}) succeeded → ${sem.name}=0.`,
                    p.id,
                    forkId
                );

                if (isSecond) {
                    engine.beginEating(p);
                    engine.setEventNarrative(
                        `${p.label} acquired ${sem.name} via wait() and started Eating.`,
                        `Both binary semaphores S_F${p.leftForkId} and S_F${p.rightForkId} are locked (0) by ${p.label}.`,
                        `${p.label} will call signal() on both forks and Room after eating.`
                    );
                } else {
                    engine.scheduleEvent(
                        engine.simTime + 1,
                        EVENT_TYPES.REQUEST_SECOND_FORK,
                        p.id,
                        `Execute wait(S_F${p.rightForkId})`
                    );
                    engine.setEventNarrative(
                        `${p.label} passed wait(Room) and wait(${sem.name}).`,
                        `Binary semaphore ${sem.name} transitioned 1 → 0 (mutual exclusion acquired).`,
                        `${p.label} will execute wait(S_F${p.rightForkId}) next.`
                    );
                }
                return true;
            }
        }

        if (!sem.queue.includes(p.id)) {
            sem.queue.push(p.id);
        }
        ctx.lastOp = `wait(${sem.name}) blocked ${p.label} (${sem.name}=0).`;
        engine.markBlocked(
            p,
            forkId,
            `Blocked on binary semaphore wait(${sem.name}); held by P${engine.forks[forkId].owner}.`
        );
        engine.setEventNarrative(
            `${p.label} executed wait(${sem.name}) and was Blocked.`,
            `${sem.name} is 0 because P${engine.forks[forkId].owner} currently holds F${forkId}.`,
            `When P${engine.forks[forkId].owner} calls signal(${sem.name}), ${p.label} will be woken.`
        );
        return false;
    },

    onBecomeHungry(engine, p, ctx) {
        p.transitionTo(PHILOSOPHER_STATES.HUNGRY, engine.simTime, 'Became hungry; executing semaphore wait()');
        engine.log(LOG_TYPES.STATE, `${p.label} became Hungry and calls wait(Room).`, p.id, null);

        if (!this._tryEnterRoom(engine, p, ctx)) {
            return;
        }
        this._tryWaitFork(engine, p, p.leftForkId, ctx, false);
    },

    onRequestSecondFork(engine, p, ctx) {
        if (
            p.state === PHILOSOPHER_STATES.EATING ||
            p.state === PHILOSOPHER_STATES.THINKING ||
            !ctx.inRoom.has(p.id) ||
            !p.heldForks.includes(p.leftForkId)
        ) {
            return;
        }
        this._tryWaitFork(engine, p, p.rightForkId, ctx, true);
    },

    onRetryAcquire(engine, p, ctx) {
        if (p.state !== PHILOSOPHER_STATES.BLOCKED && p.state !== PHILOSOPHER_STATES.WAITING) {
            return;
        }
        if (!ctx.inRoom.has(p.id)) {
            if (!this._tryEnterRoom(engine, p, ctx)) {
                p.consecutiveFailedRequests += 1;
                return;
            }
            if (!this._tryWaitFork(engine, p, p.leftForkId, ctx, false)) {
                p.consecutiveFailedRequests += 1;
            }
            return;
        }

        if (!p.heldForks.includes(p.leftForkId)) {
            if (!this._tryWaitFork(engine, p, p.leftForkId, ctx, false)) {
                p.consecutiveFailedRequests += 1;
            }
        } else if (!p.heldForks.includes(p.rightForkId)) {
            if (!this._tryWaitFork(engine, p, p.rightForkId, ctx, true)) {
                p.consecutiveFailedRequests += 1;
            }
        }
    },

    onFinishEating(engine, p, ctx) {
        engine.releaseBothForks(p);

        const woken = [];
        for (const fid of [p.leftForkId, p.rightForkId]) {
            const sem = ctx.forkSems[fid];
            sem.value = 1;
            sem.signals += 1;
            ctx.totalSignalOps += 1;
            engine.log(LOG_TYPES.RELEASE, `${p.label} called signal(${sem.name}) → ${sem.name}=1.`, p.id, fid);
            if (sem.queue.length > 0) {
                const nextPid = sem.queue.shift();
                woken.push(nextPid);
                engine.scheduleUniqueRetry(nextPid, engine.simTime + 1, `Woken by signal(${sem.name})`);
            }
        }

        // Release room semaphore
        if (ctx.inRoom.has(p.id)) {
            ctx.inRoom.delete(p.id);
            ctx.roomSem.value = Math.min(ctx.roomSem.max, ctx.roomSem.value + 1);
            ctx.roomSem.signals += 1;
            ctx.totalSignalOps += 1;
            engine.log(
                LOG_TYPES.RELEASE,
                `${p.label} called signal(Room) → Room=${ctx.roomSem.value}/${ctx.roomSem.max}.`,
                p.id,
                null
            );
            if (ctx.roomSem.queue.length > 0) {
                const nextRoomPid = ctx.roomSem.queue.shift();
                woken.push(nextRoomPid);
                engine.scheduleUniqueRetry(nextRoomPid, engine.simTime + 1, 'Woken by signal(Room)');
            }
        }

        engine.finishEatingAndThink(p);
        ctx.lastOp = `${p.label} signaled S_F${p.leftForkId}, S_F${p.rightForkId}, and Room.`;

        const uniqueWoken = [...new Set(woken)];
        engine.setEventNarrative(
            `${p.label} finished Eating and executed signal() on both forks and Room.`,
            `Binary semaphores S_F${p.leftForkId} & S_F${p.rightForkId} returned to 1; Room is now ${ctx.roomSem.value}/${ctx.roomSem.max}.`,
            uniqueWoken.length > 0
                ? `Woken philosopher(s): ${uniqueWoken.map((id) => `P${id}`).join(', ')}.`
                : `All signaled semaphores are open for incoming requests.`
        );
    },

    getStatusSnapshot(ctx) {
        const forkSemSummary = ctx.forkSems
            .map((s) => `${s.name}:${s.value}${s.queue.length ? `(Q:${s.queue.map((id) => 'P' + id).join(',')})` : ''}`)
            .join(' | ');
        return {
            title: 'Semaphore Behavior Status (Simulated)',
            summary: ctx.lastOp,
            items: [
                {
                    label: 'Room Counting Semaphore',
                    value: `${ctx.roomSem.value}/${ctx.roomSem.max} available${
                        ctx.roomSem.queue.length ? ` | Queue: ${ctx.roomSem.queue.map((id) => 'P' + id).join(', ')}` : ''
                    }`
                },
                { label: 'Binary Fork Semaphores (1=free, 0=locked)', value: forkSemSummary },
                { label: 'Operations Executed', value: `${ctx.totalWaitOps} wait(P) / ${ctx.totalSignalOps} signal(V)` }
            ]
        };
    }
};