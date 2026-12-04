# The Station runs deterministically on Sim Time in a Web Worker

The sim worker owns the clock; Scans, timers, Motion Profiles, Process Models and trends all advance on Sim Time, never wall-clock, and randomness goes through a seeded generator. This is what lets the speed slider work, lets the Autograder run a 60-second Lab in milliseconds, and makes a failing Test Case replay identically.
