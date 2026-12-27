/**
 * statistics.js
 * Aggregates accurate, real-time OS simulation statistics strictly from
 * recorded simulation state and events. Never fabricates placeholder numbers.
 */

import { PHILOSOPHER_STATES } from './state.js';
import { calculateMealFairness } from './starvation.js';

export class StatisticsTracker {
    constructor() {
        this.reset();
    }

    reset() {
        this.totalMeals = 0;
        this.totalAllocations = 0;
        this.totalReleases = 0;
        this.totalFailedRequests = 0;
        this.deadlockOccurrences = 0;
        this.deadlockDetectedAt = null;
        this.starvationWarnings = 0;
        this.peakConcurrentEaters = 0;
        this.processedEvents = 0;
    }

    recordAllocation() {
        this.totalAllocations += 1;
    }

    recordRelease() {
        this.totalReleases += 1;
    }

    recordFailedRequest() {
        this.totalFailedRequests += 1;
    }

    recordMealCompleted() {
        this.totalMeals += 1;
    }

    recordDeadlock(simTime) {
        this.deadlockOccurrences += 1;
        if (this.deadlockDetectedAt === null) {
            this.deadlockDetectedAt = simTime;
        }
    }

    recordStarvationWarning() {
        this.starvationWarnings += 1;
    }

    recordEventProcessed() {
        this.processedEvents += 1;
    }

    updatePeakConcurrency(eatingCount) {
        if (eatingCount > this.peakConcurrentEaters) {
            this.peakConcurrentEaters = eatingCount;
        }
    }

    /**
     * Computes a full live snapshot from current philosophers and forks.
     */
    computeSnapshot(philosophers, forks, simTime) {
        const n = philosophers.length;

        let eatingCount = 0;
        let hungryCount = 0;
        let waitingCount = 0;
        let thinkingCount = 0;
        let blockedCount = 0;

        let sumWait = 0;
        let maxWait = 0;
        const perPhilosopher = [];

        for (const p of philosophers) {
            if (p.state === PHILOSOPHER_STATES.EATING) eatingCount += 1;
            else if (p.state === PHILOSOPHER_STATES.HUNGRY) hungryCount += 1;
            else if (p.state === PHILOSOPHER_STATES.WAITING) waitingCount += 1;
            else if (p.state === PHILOSOPHER_STATES.BLOCKED) blockedCount += 1;
            else thinkingCount += 1;

            const totalWait = p.getTotalWaitDuration(simTime);
            const currentWait = p.getCurrentWaitDuration(simTime);
            const pMaxWait = Math.max(p.maxSingleWait, currentWait);

            sumWait += totalWait;
            if (pMaxWait > maxWait) {
                maxWait = pMaxWait;
            }

            perPhilosopher.push({
                id: p.id,
                label: p.label,
                state: p.state,
                mealsCompleted: p.mealsCompleted,
                totalWait,
                currentWait,
                maxWait: pMaxWait,
                starving: p.starving,
                inDeadlock: p.inDeadlock
            });
        }

        this.updatePeakConcurrency(eatingCount);

        let availableForks = 0;
        let occupiedForks = 0;
        let totalForkBusyTicks = 0;

        for (const f of forks) {
            if (f.isAvailable) availableForks += 1;
            else occupiedForks += 1;
            totalForkBusyTicks += f.getBusyDuration(simTime);
        }

        const avgWaitingTime = n > 0 ? Number((sumWait / n).toFixed(2)) : 0;
        const resourceUtilization =
            simTime > 0 && forks.length > 0
                ? Number(((totalForkBusyTicks / (forks.length * simTime)) * 100).toFixed(1))
                : 0;

        const fairness = calculateMealFairness(philosophers);

        return {
            simTime,
            processedEvents: this.processedEvents,
            totalMeals: this.totalMeals,
            totalAllocations: this.totalAllocations,
            totalReleases: this.totalReleases,
            totalFailedRequests: this.totalFailedRequests,
            eatingCount,
            hungryCount,
            waitingCount: waitingCount + blockedCount,
            onlyWaitingCount: waitingCount,
            blockedCount,
            thinkingCount,
            availableForks,
            occupiedForks,
            avgWaitingTime,
            maxWaitingTime: maxWait,
            resourceUtilization: Math.min(100, resourceUtilization),
            deadlockOccurrences: this.deadlockOccurrences,
            deadlockDetectedAt: this.deadlockDetectedAt,
            starvationWarnings: this.starvationWarnings,
            peakConcurrentEaters: this.peakConcurrentEaters,
            fairness,
            perPhilosopher
        };
    }
}