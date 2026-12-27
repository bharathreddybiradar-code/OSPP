/**
 * deadlock.js
 * Implements genuine deadlock detection by constructing a Wait-For Graph (WFG)
 * from actual philosopher waiting requests and fork ownership, then running
 * DFS cycle detection.
 *
 * A waiting philosopher is NOT deadlocked unless it is part of a closed
 * circular dependency where every involved process holds a resource needed
 * by another process in the cycle and none is currently eating.
 */

import { PHILOSOPHER_STATES } from './state.js';

/**
 * Builds the Wait-For Graph from current philosophers and forks.
 * Directed edge Pi -> Pj means Pi is waiting for a fork currently owned by Pj.
 */
export function buildWaitForGraph(philosophers, forks) {
    const nodes = philosophers.map((p) => p.id);
    const edges = [];
    const adjacency = new Map();

    for (const id of nodes) {
        adjacency.set(id, []);
    }

    for (const p of philosophers) {
        const isWaiting =
            p.state === PHILOSOPHER_STATES.WAITING ||
            p.state === PHILOSOPHER_STATES.BLOCKED;

        if (!isWaiting || p.requestedFork === null) {
            continue;
        }

        const fork = forks[p.requestedFork];
        if (!fork || fork.owner === null || fork.owner === p.id) {
            continue;
        }

        const ownerPhilosopher = philosophers[fork.owner];
        // Edge exists because p cannot proceed until fork.owner releases fork.id
        const edge = {
            from: p.id,
            to: fork.owner,
            forkId: fork.id,
            ownerIsEating: ownerPhilosopher.state === PHILOSOPHER_STATES.EATING
        };
        edges.push(edge);
        adjacency.get(p.id).push(edge);
    }

    return { nodes, edges, adjacency };
}

/**
 * Detects a genuine circular-wait deadlock cycle in the Wait-For Graph.
 * Also evaluates which of the four Coffman deadlock conditions currently hold.
 */
export function detectDeadlock(philosophers, forks) {
    const graph = buildWaitForGraph(philosophers, forks);
    const { nodes, edges, adjacency } = graph;

    // Track Coffman conditions dynamically for the educational panel
    const anyForkHeld = forks.some((f) => f.owner !== null);
    const anyPartialHoldAndWait = philosophers.some(
        (p) =>
            p.heldForks.length === 1 &&
            (p.state === PHILOSOPHER_STATES.WAITING || p.state === PHILOSOPHER_STATES.BLOCKED)
    );

    // DFS with 3-color marking: 0 = unvisited, 1 = on stack, 2 = completed
    const color = new Map(nodes.map((id) => [id, 0]));
    const parentEdge = new Map();
    let detectedCycleNodes = null;
    let detectedCycleEdges = null;

    function dfs(u) {
        color.set(u, 1);
        const outEdges = adjacency.get(u) || [];
        for (const edge of outEdges) {
            const v = edge.to;
            // If target process is actively eating, it will finish and release resources,
            // so a cycle through an eating philosopher cannot happen (eating has out-degree 0).
            if (color.get(v) === 1) {
                // Reconstruct directed cycle v -> ... -> u -> v
                const cycleNodes = [v];
                const cycleEdges = [edge];
                let curr = u;
                while (curr !== v && parentEdge.has(curr)) {
                    cycleNodes.push(curr);
                    const pe = parentEdge.get(curr);
                    cycleEdges.push(pe);
                    curr = pe.from;
                }
                cycleNodes.reverse();
                cycleEdges.reverse();

                // Verify every node in the cycle holds at least one fork needed by another
                // and none is currently EATING
                const validCycle = cycleNodes.every((pid) => {
                    const ph = philosophers[pid];
                    return (
                        ph.state !== PHILOSOPHER_STATES.EATING &&
                        ph.heldForks.length > 0 &&
                        ph.requestedFork !== null
                    );
                });

                if (validCycle && cycleNodes.length >= 2) {
                    detectedCycleNodes = cycleNodes;
                    detectedCycleEdges = cycleEdges;
                    return true;
                }
            } else if (color.get(v) === 0) {
                parentEdge.set(v, edge);
                if (dfs(v)) return true;
            }
        }
        color.set(u, 2);
        return false;
    }

    for (const id of nodes) {
        if (color.get(id) === 0) {
            if (dfs(id)) break;
        }
    }

    const detected = detectedCycleNodes !== null;
    const involvedPhilosophers = detected ? [...detectedCycleNodes] : [];
    const involvedForks = detected
        ? [...new Set(detectedCycleEdges.map((e) => e.forkId))]
        : [];

    const breakdown = detected
        ? involvedPhilosophers.map((pid) => {
              const p = philosophers[pid];
              return {
                  philosopherId: pid,
                  label: p.label,
                  heldForks: [...p.heldForks],
                  requestedFork: p.requestedFork
              };
          })
        : [];

    const cycleText = detected
        ? `${involvedPhilosophers.map((id) => `P${id}`).join(' → ')} → P${involvedPhilosophers[0]}`
        : '';

    return {
        detected,
        cycle: involvedPhilosophers,
        cycleEdges: detectedCycleEdges || [],
        cycleText,
        involvedPhilosophers,
        involvedForks,
        breakdown,
        graph: {
            nodes,
            edges
        },
        conditions: {
            mutualExclusion: anyForkHeld,
            holdAndWait: anyPartialHoldAndWait,
            noPreemption: anyForkHeld,
            circularWait: detected
        },
        explanation: detected
            ? `Circular wait detected (${cycleText}). Every philosopher in this cycle holds one fork and is waiting for another fork held by the next philosopher, so no one can proceed.`
            : 'No circular wait detected. Waiting philosophers can still make progress once neighbors finish eating.'
    };
}