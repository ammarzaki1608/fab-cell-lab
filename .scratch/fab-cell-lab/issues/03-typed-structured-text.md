# 03: Typed Structured Text with inline Diagnostics

**What to build:** The learner can declare and use INT, DINT, REAL, TIME and arrays, and write IF/ELSIF/CASE/FOR/WHILE. Mistakes are underlined in the editor at the exact location as they type.

**Blocked by:** 01 (Walking skeleton)

**Status:** ready-for-agent

- [ ] Elementary types INT, DINT, REAL, BOOL, TIME (with T#… literals) and one-dimensional arrays are supported with IEC typing rules
- [ ] Type mismatches (e.g. REAL assigned to INT without conversion) produce Diagnostics, not runtime surprises
- [ ] IF/ELSIF/ELSE, CASE, FOR, WHILE work; WHILE has a per-Scan iteration guard that reports a Diagnostic-style runtime fault instead of freezing
- [ ] Editor has ST syntax highlighting and shows Diagnostics inline at the reported location
- [ ] All behaviour tested at the Station seam: Program text in, Diagnostics or Tag values out
