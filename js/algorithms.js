/**
 * algorithms.js
 * Central registry exposing all five Dining Philosophers synchronization algorithms.
 */

import { ALGORITHMS } from './state.js';
import { naiveAlgorithm } from './algorithms/naive.js';
import { resourceOrderingAlgorithm } from './algorithms/resourceOrdering.js';
import { waiterAlgorithm } from './algorithms/waiter.js';
import { semaphoreAlgorithm } from './algorithms/semaphore.js';
import { monitorAlgorithm } from './algorithms/monitor.js';

export const ALGORITHM_REGISTRY = Object.freeze({
    [ALGORITHMS.NAIVE]: naiveAlgorithm,
    [ALGORITHMS.RESOURCE_ORDERING]: resourceOrderingAlgorithm,
    [ALGORITHMS.WAITER]: waiterAlgorithm,
    [ALGORITHMS.SEMAPHORE]: semaphoreAlgorithm,
    [ALGORITHMS.MONITOR]: monitorAlgorithm
});

export const ALGORITHM_LIST = Object.freeze([
    naiveAlgorithm,
    resourceOrderingAlgorithm,
    waiterAlgorithm,
    semaphoreAlgorithm,
    monitorAlgorithm
]);

export function getAlgorithmById(id) {
    return ALGORITHM_REGISTRY[id] || naiveAlgorithm;
}