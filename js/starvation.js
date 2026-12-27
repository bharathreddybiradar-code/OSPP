/**
 * starvation.js
 * Monitors prolonged unfair waiting independently from deadlock detection.
 *
 * Key distinction:
 * - Deadlock: Circular wait stops all involved philosophers permanently.
 * - Starvation: The table IS still making progress (others are eating),
 *   yet one or more philosophers wait past the configured threshold without eating.
 */

import { PHILOSOPHER_STATES } from './state.js';

/**
 * Evaluates all philosophers for starvation warnings.
 * Returns newly triggered warnings and an overall fairness snapshot.
 */
export function evaluateStarvation({
    philosophers,
    simTime,
    totalMeals,
    threshold,
    isDeadlocked
}) {
    const newWarnings = [];
    const starvingIds = [];

    // Do not confuse deadlock with starvation
    if (!isDeadlocked) {
        for (const p of philosophers) {
            const isWaiting =
                p.state === PHILOSOPHER_STATES.WAITING ||
                p.state === PHILOSOPHER_STATES.BLOCKED;

            if (!isWaiting) {
                p.starving = false;
                continue;
            }

            const waited = p.getCurrentWaitDuration(simTime);
            const mealsCompletedSinceWait = totalMeals - p.eatCountAtWaitStart;

            // Starvation condition:
            // 1. Philosopher waited >= threshold ticks (or repeated failed retries + long wait)
            // 2. Other philosophers have made progress (system is NOT stuck in deadlock)
            const exceededDuration = waited >= threshold;
            const exceededRetries =
                p.consecutiveFailedRequests >= Math.max(3, Math.ceil(threshold / 3)) &&
                waited >= Math.floor(threshold * 0.65);

            const systemMakingProgress = mealsCompletedSinceWait >= 1 || totalMeals >= 1;

            if ((exceededDuration || exceededRetries) && systemMakingProgress) {
                p.starving = true;
                starvingIds.push(p.id);

                if (!p.starvationWarnedThisWait) {
                    p.starvationWarnedThisWait = true;
                    p.starvationWarnings += 1;
                    newWarnings.push({
                        philosopherId: p.id,
                        label: p.label,
                        waitDuration: waited,
                        failedRequests: p.consecutiveFailedRequests,
                        mealsCompleted: p.mealsCompleted,
                        othersMealsDuringWait: mealsCompletedSinceWait,
                        simTime,
                        message: `${p.label} has waited ${waited} ticks (${p.consecutiveFailedRequests} failed attempts) while others completed ${mealsCompletedSinceWait} meal(s).`
                    });
                }
            } else {
                p.starving = false;
            }
        }
    } else {
        // Under deadlock, clear starvation flags so deadlock is reported cleanly
        for (const p of philosophers) {
            p.starving = false;
        }
    }

    const fairness = calculateMealFairness(philosophers);

    return {
        newWarnings,
        starvingIds,
        threshold,
        fairness
    };
}

/**
 * Computes Jain's Fairness Index over philosopher meal counts.
 * Range: 0 to 1 (1.00 = perfectly equal meal distribution).
 */
export function calculateMealFairness(philosophers) {
    const counts = philosophers.map((p) => p.mealsCompleted);
    const total = counts.reduce((sum, c) => sum + c, 0);
    const n = counts.length;

    if (n === 0 || total === 0) {
        return {
            jainIndex: 1,
            minMeals: 0,
            maxMeals: 0,
            spread: 0,
            label: 'No meals yet'
        };
    }

    const sumSquares = counts.reduce((sum, c) => sum + c * c, 0);
    const jainIndex = (total * total) / (n * sumSquares);
    const minMeals = Math.min(...counts);
    const maxMeals = Math.max(...counts);
    const spread = maxMeals - minMeals;

    let label = 'Balanced';
    if (jainIndex < 0.7) {
        label = 'Unequal';
    } else if (jainIndex < 0.9) {
        label = 'Moderate';
    }

    return {
        jainIndex: Number(jainIndex.toFixed(3)),
        minMeals,
        maxMeals,
        spread,
        label
    };
}