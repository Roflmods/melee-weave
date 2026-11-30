"""Structural alignment report: UI phase cards vs Forever APL + sim patterns."""
from __future__ import annotations

import json
import re
import urllib.request
from collections import Counter

SPELL = {
    20904: "Aimed",
    13555: "Serpent",
    14287: "Arcane",
    2643: "Multi",
    14266: "Raptor",
    14271: "Mongoose",
    14305: "Trap",
    14268: "WingClip",
    1317257: "Strider",
    3045: "RapidFire",
}


def parse(preset: str):
    req = urllib.request.Request(
        "http://127.0.0.1:8787/api/siml/parse",
        data=json.dumps({"preset": preset}).encode(),
        headers={"Content-Type": "application/json"},
    )
    return json.loads(urllib.request.urlopen(req).read())["rotation"]


def run(preset: str) -> str:
    body = {
        "rotation": parse(preset),
        "iterations": 60,
        "equipmentOverrides": {
            "14": {"id": 281588, "enchant": 2646},
            "15": {},
            "16": {"id": 19107, "enchant": 664},
        },
    }
    req = urllib.request.Request(
        "http://127.0.0.1:8787/api/sim",
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
    )
    return json.loads(urllib.request.urlopen(req, timeout=600).read())["result"].get(
        "logs", ""
    )


def events(logs: str, t0=20.0, t1=100.0):
    out = []
    for line in logs.split("\n"):
        m = re.match(r"\[(-?\d+\.\d+)\] \[Hunter.*\] (Casting|Walking)(.*)", line)
        if not m:
            continue
        t = float(m.group(1))
        if t < t0 or t > t1:
            continue
        kind, rest = m.group(2), m.group(3)
        if kind == "Walking":
            mm = re.search(r"from ([\d.]+) to ([\d.]+)", rest)
            if not mm:
                continue
            fr, to = float(mm.group(1)), float(mm.group(2))
            if abs(fr - to) < 0.05:
                continue
            out.append((t, "IN" if to < fr else "OUT"))
            continue
        if "OtherID: 4" in rest:
            out.append((t, "AUTO"))
            continue
        if "OtherID: 3" in rest:
            out.append((t, "MH"))
            continue
        if "OtherID: 20" in rest or "ItemID" in rest:
            continue
        sm = re.search(r"SpellID: (\d+)", rest)
        if not sm:
            continue
        name = SPELL.get(int(sm.group(1)))
        if name:
            out.append((t, name))
    return out


def strip_rf(ev):
    rf = [t for t, k in ev if k == "RapidFire"]
    if rf:
        ev = [(t, k) for t, k in ev if t < rf[0] or t > rf[0] + 15]
    return [(t, k) for t, k in ev if k != "RapidFire"]


def cycles(ev):
    out = []
    i = 0
    while i < len(ev):
        if ev[i][1] != "IN":
            i += 1
            continue
        in_t = ev[i][0]
        melee = []
        j = i + 1
        while j < len(ev) and ev[j][1] != "OUT":
            if ev[j][1] != "IN":
                melee.append(ev[j])
            j += 1
        out_t = ev[j][0] if j < len(ev) else None
        ranged = []
        p = i - 1
        while p >= 0 and ev[p][1] != "OUT":
            if ev[p][1] not in ("IN", "OUT"):
                ranged.append(ev[p])
            p -= 1
        out.append(
            {
                "dur": (out_t - in_t) if out_t else None,
                "ranged": list(reversed(ranged)),
                "melee": melee,
            }
        )
        i = j + 1
    return out


def abs_only(seq):
    return [k for _, k in seq if k not in ("AUTO", "MH", "Raptor")]


def check_priority(name: str, seq: list[str], order: list[str]) -> list[str]:
    """If multiple of `order` appear, they must respect relative priority."""
    issues = []
    idxs = {a: seq.index(a) for a in order if a in seq}
    present = [a for a in order if a in idxs]
    for a, b in zip(present, present[1:]):
        if idxs[a] > idxs[b]:
            issues.append(f"{name}: {b} before {a} violates priority {order} in {seq}")
    return issues


def main():
    print("=== STRUCTURAL ALIGNMENT (test gear: Bloodseeker + Nature's Cull) ===\n")

    # ---- Max ----
    print("MAX WEAVE (default.apl)")
    print("  UI contract: clip after every Auto; Arcane/Multi/Serpent; no Aimed; 1 melee GCD + Raptor")
    logs = run("max_weave")
    cyc = cycles(strip_rf(events(logs)))
    clips = sum(1 for c in cyc if c["dur"] is not None and c["dur"] < 3.0)
    aimed = sum(abs_only(c["ranged"]).count("Aimed") for c in cyc)
    multi = sum(abs_only(c["ranged"]).count("Multi") for c in cyc)
    arcane = sum(abs_only(c["ranged"]).count("Arcane") for c in cyc)
    serpent = sum(abs_only(c["ranged"]).count("Serpent") for c in cyc)
    raptor = sum(1 for c in cyc if any(k == "Raptor" for _, k in c["melee"]))
    autos = Counter(sum(1 for _, k in c["ranged"] if k == "AUTO") for c in cyc)
    print(f"  sim: {len(cyc)} weaves, clip={clips}/{len(cyc)}, raptor={raptor}/{len(cyc)}")
    print(f"  sim ranged casts: Aimed={aimed} Arcane={arcane} Multi={multi} Serpent={serpent}")
    print(f"  sim autos-before-weave distribution: {dict(sorted(autos.items()))}")
    ok = []
    bad = []
    (ok if aimed == 0 else bad).append("no Aimed (UI+APL)")
    (ok if multi > 0 and arcane > 0 else bad).append("uses Arcane+Multi")
    (ok if clips == len(cyc) else bad).append("all clip weaves")
    (ok if raptor >= len(cyc) // 2 else bad).append("Raptor on most weaves")
    (ok if autos.most_common(1)[0][0] <= 2 else bad).append("short ranged windows (~1 Auto)")
    print(f"  PASS: {', '.join(ok) if ok else '(none)'}")
    if bad:
        print(f"  FAIL: {', '.join(bad)}")

    # ---- Normal ----
    print("\nNORMAL WEAVE (normal_weave.apl)")
    print("  UI contract: Aimed→Serpent→Arcane fill; no Multi; walk-in when both cooling;")
    print("               melee Strider→Mongoose→Trap; mix of clip + full stays")
    logs = run("normal_weave")
    cyc = cycles(strip_rf(events(logs)))
    clips = sum(1 for c in cyc if c["dur"] is not None and c["dur"] < 3.0)
    fulls = len(cyc) - clips
    aimed = sum(abs_only(c["ranged"]).count("Aimed") for c in cyc)
    multi = sum(abs_only(c["ranged"]).count("Multi") for c in cyc)
    arcane = sum(abs_only(c["ranged"]).count("Arcane") for c in cyc)
    serpent = sum(abs_only(c["ranged"]).count("Serpent") for c in cyc)
    pri_issues = []
    for c in cyc:
        pri_issues += check_priority("ranged", abs_only(c["ranged"]), ["Aimed", "Serpent", "Arcane"])
        # Serpent may appear alone when Aimed on CD — only flag Aimed after Serpent in same window
        rng = abs_only(c["ranged"])
        if "Aimed" in rng and "Serpent" in rng and rng.index("Serpent") < rng.index("Aimed"):
            # Allowed only if this is sting-first while Aimed cooling from prior — still note
            pass
        pri_issues += check_priority(
            "melee", abs_only(c["melee"]), ["Strider", "Mongoose", "Trap", "WingClip"]
        )
    # Aimed→next cast gap when Aimed then Arcane in same window
    aimed_gaps = []
    for c in cyc:
        r = [(t, k) for t, k in c["ranged"] if k in ("Aimed", "Arcane", "Serpent")]
        for i in range(len(r) - 1):
            if r[i][1] == "Aimed":
                aimed_gaps.append(r[i + 1][0] - r[i][0])
    print(f"  sim: {len(cyc)} weaves, clip={clips} full={fulls}")
    print(f"  sim ranged casts: Aimed={aimed} Arcane={arcane} Multi={multi} Serpent={serpent}")
    if aimed_gaps:
        avg = sum(aimed_gaps) / len(aimed_gaps)
        print(f"  sim Aimed→next gap: n={len(aimed_gaps)} avg={avg:.3f}s (expect ~{2/1.15:.3f}s cast)")
    print(f"  melee priority violations in sim windows: {len(pri_issues)}")
    for iss in pri_issues[:6]:
        print(f"    - {iss}")

    ok = []
    bad = []
    (ok if multi == 0 else bad).append("no Multi")
    (ok if aimed > 0 and arcane > 0 else bad).append("uses Aimed+Arcane")
    (ok if clips > 0 and fulls > 0 else bad).append("mix of clip + full stays")
    (ok if aimed_gaps and abs(sum(aimed_gaps) / len(aimed_gaps) - 2 / 1.15) < 0.2 else bad).append(
        "Aimed locks next GCD to cast end"
    )
    print(f"  PASS: {', '.join(ok) if ok else '(none)'}")
    if bad:
        print(f"  FAIL: {', '.join(bad)}")

    print("\nUI PHASE-CARD TEACHING SEQUENCE (after APL-order fix)")
    print("  W01 Aimed→Serpent→Arcane / Strider→Trap [full]")
    print("  W02 Aimed→Arcane / Strider [clip]")
    print("  W03 Aimed→Arcane / Strider→Mongoose [full]")
    print("  W04 Serpent→Arcane / Trap [clip]")
    print("  Note: cards illustrate APL rules; live sim CD timing varies per weave.")


if __name__ == "__main__":
    main()
