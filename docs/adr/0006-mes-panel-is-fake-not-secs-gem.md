# The MES Panel speaks Tags, not SECS/GEM

The host layer is a fake MES Panel that issues carrier-in, recipe-select and start-lot and reads the E10 State through the Tag Table, using E84/E87/E10 vocabulary. A real SECS-II/HSMS stack would teach message encoding rather than control, and would be a project of its own.
