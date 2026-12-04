# 13: SCADA tab: alarms, trends, event log, E10 timeline

**What to build:** A SCADA tab shows an alarm banner with acknowledge, two trend pens over the last 60 s of Sim Time, an event log of state changes and alarms, and the E10 State timeline.

**Blocked by:** 10 (Lab 5)

**Status:** ready-for-agent

- [ ] Alarm definitions are data: Tag condition → priority and message; active/acknowledged/cleared states
- [ ] Trend pens selectable from any numeric Tag, backed by a 60 s Sim Time ring buffer
- [ ] Event log records alarms and E10 State changes with Sim Time stamps
- [ ] E10 timeline shows state durations
- [ ] SCADA reads only the Tag Table and alarm state; it never reaches into Mechanisms
