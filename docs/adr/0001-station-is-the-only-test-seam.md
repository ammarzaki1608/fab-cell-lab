# The Station is the only test seam

Everything above the simulation (Autograder, SCADA, MES Panel, HMI, 3D view) reaches the Cell only through the Station's Tag Table, Sim Time control and Scan Snapshots. We test there and nowhere lower or higher by default, so the renderer and the editor can change without touching a single Test Case, and every Lab is gradable headless in milliseconds.

## Consequences

- A Mechanism never reads another Mechanism or the scene; what it knows arrives as Tags.
- The 3D view gets a thin page-level smoke check, not unit tests.
