# Dining Philosophers OS Simulator

An interactive, offline-ready Operating Systems visualization and discrete-event simulator for the classic **Dining Philosophers Problem**.

## Features
- **5 Synchronization Algorithms:** Naive (Left-Then-Right), Resource Ordering (Dijkstra's Hierarchy), Central Waiter (Arbitrator), Semaphore Behavior Simulation (Room N-1 + Binary Fork Semaphores), and Monitor (Condition Variables).
- **Genuine Deadlock Detection:** Constructs a live **Wait-For Graph (WFG)** and runs 3-color DFS cycle detection alongside real-time tracking of the 4 Coffman conditions.
- **Independent Starvation Monitoring:** Detects prolonged waiting when the table is still making progress and computes **Jain's Fairness Index**.
- **Interactive SVG Table & Offline Charts:** Supports 2 to 10 philosophers with smooth fork pickup/release animations, click-to-inspect philosopher/fork details, and inline SVG bar charts.
- **Fair 5-Algorithm Benchmark:** Runs all five strategies synchronously under identical seeds and table sizes, storing results in `localStorage`.

## Running Locally
Because the project uses native ES6 JavaScript modules (`import` / `export`), open it through a local HTTP server rather than `file://`:
- **VS Code Live Server:** Open the folder in VS Code and click **Go Live** in the bottom-right status bar.
- **Python:** Run `python -m http.server 5500` in the project directory and open `http://localhost:5500`.