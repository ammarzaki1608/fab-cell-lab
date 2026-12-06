# 05: Autograder and Lab 1: EFEM door interlock

**What to build:** The learner opens Lab 1, reads a short briefing and the Tags they may use, edits a starting Program, and runs the Autograder. Each Test Case shows pass or fail. A failure shows the Scan number, Tag, expected and actual value, and can be replayed in the 3D Cell. Progress is kept in localStorage.

**Blocked by:** 02 (Scan control and Scan Snapshot inspector)

**Status:** done

- [x] A Lab is pure data: briefing, allowed Tags, starting Program, Cell configuration, Test Cases, reference solution
- [x] Test Case steps: write/force Tag, advance Sim Time or Scans, wait-until with timeout, assert (equals / within tolerance / became true within)
- [x] Autograder runs headless and reports Scan, Tag, expected, actual for the first failing assertion
- [x] Replay re-runs a failing Test Case in the visible Cell at reduced speed
- [x] Lab 1: EFEM door may only unlock when the robot is home and no transfer is active; Test Cases cover each interlock condition
- [x] CI rule added: every Lab's reference solution passes and its starting Program fails
- [x] Lab completion persists across a page reload
