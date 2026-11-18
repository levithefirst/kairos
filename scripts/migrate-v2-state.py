#!/usr/bin/env python3
"""One-off: turn the v1 deploy state into a v2 starting state (keep tokens/pair/skewer/relayer, redeploy vault+reactive).
Usage: python3 scripts/migrate-v2-state.py <in-state.json> <out-state.json>"""
import json, sys
s = json.load(open(sys.argv[1]))
if s.get("previous"):
    sys.exit("already migrated")
s["previous"] = {k: s[k] for k in ("vault", "reactive", "lasnaDeployBlock", "baseDeployBlock") if k in s}
for k in ("vault", "deposited", "vaultFunded", "reactivePredicted", "lasnaNonce", "reactive", "lasnaDeployBlock", "baseDeployBlock", "gasSpent"):
    s.pop(k, None)
json.dump(s, open(sys.argv[2], "w"), indent=2)
open(sys.argv[2], "a").write("\n")
print("v2 state written; previous =", s["previous"])
