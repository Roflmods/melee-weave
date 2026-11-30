"""Compare Forever max/normal weave sims to UI phase-card sequences."""
from __future__ import annotations

import json
import re
import urllib.request
from typing import Any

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

# Expected UI Normal weave (from weaveRotation.ts builders)
# UI Normal phase cards (APL priority order — teaching sequence, not a literal log replay)
UI_NORMAL = [
    {
        "id": "W01",
        "ranged": ["Aimed", "Serpent", "Arcane"],
        "melee": ["Strider", "Trap"],
        "style": "full",  # leave after MH #1 (faded #2)
        "raptor": True,
    },
    {
        "id": "W02",
        "ranged": ["Aimed", "Arcane"],
        "melee": ["Strider"],
        "style": "clip",
        "raptor": True,
    },
    {
        "id": "W03",
        "ranged": ["Aimed", "Arcane"],
        "melee": ["Strider", "Mongoose"],
        "style": "full",
        "raptor": True,
    },
    {
        "id": "W04",
        "ranged": ["Serpent", "Arcane"],
        "melee": ["Trap"],
        "style": "clip",
        "raptor": True,
    },
]

# Max weave: clip after every Auto — Arcane/Multi/Serpent fill, melee clip with Raptor
# Exact GCD fill varies; we check pattern: 1 Auto of ranged GCDs then short melee with Raptor


def parse(preset: str) -> Any:
    req = urllib.request.Request(
        "http://127.0.0.1:8787/api/siml/parse",
        data=json.dumps({"preset": preset}).encode(),
        headers={"Content-Type": "application/json"},
    )
    return json.loads(urllib.request.urlopen(req).read())["rotation"]


def run(preset: str) -> str:
    body = {
        "rotation": parse(preset),
        "iterations": 80,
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


def events(logs: str, t0: float = 20.0, t1: float = 120.0) -> list[tuple[float, str]]:
    out: list[tuple[float, str]] = []
    for line in logs.split("\n"):
        m = re.match(r"\[(-?\d+\.\d+)\] \[Hunter.*\] (Casting|Walking)(.*)", line)
        if not m:
            continue
        t = float(m.group(1))
        if t < t0 or t > t1:
            continue
        kind = m.group(2)
        rest = m.group(3)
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


def strip_rf(ev: list[tuple[float, str]]) -> list[tuple[float, str]]:
    rf = [t for t, k in ev if k == "RapidFire"]
    if rf:
        ev = [(t, k) for t, k in ev if t < rf[0] or t > rf[0] + 15]
    return [(t, k) for t, k in ev if k != "RapidFire"]


def weave_cycles(ev: list[tuple[float, str]]) -> list[dict[str, Any]]:
    cycles: list[dict[str, Any]] = []
    i = 0
    while i < len(ev):
        t, k = ev[i]
        if k != "IN":
            i += 1
            continue
        in_t = t
        melee: list[tuple[float, str]] = []
        j = i + 1
        while j < len(ev) and ev[j][1] != "OUT":
            if ev[j][1] != "IN":
                melee.append(ev[j])
            j += 1
        out_t = ev[j][0] if j < len(ev) else None
        ranged: list[tuple[float, str]] = []
        p = i - 1
        while p >= 0 and ev[p][1] != "OUT":
            if ev[p][1] not in ("IN", "OUT"):
                ranged.append(ev[p])
            p -= 1
        ranged = list(reversed(ranged))
        cycles.append(
            {
                "in": in_t,
                "out": out_t,
                "melee_dur": (out_t - in_t) if out_t else None,
                "ranged": ranged,
                "melee": melee,
            }
        )
        i = j + 1 if out_t else j + 1
    return cycles


def abilities(seq: list[tuple[float, str]], skip_auto_mh: bool = True) -> list[str]:
    out = []
    for _, k in seq:
        if skip_auto_mh and k in ("AUTO", "MH"):
            continue
        if k == "Raptor":
            continue  # tagged separately
        out.append(k)
    return out


def classify_style(melee_dur: float | None) -> str:
    if melee_dur is None:
        return "?"
    # Full stay ~ leave after MH#1 (~3.3 + connect/reaction) ≈ 3.5–4.5s+;
    # Clip leave early inside MH#1 ≈ < ~2.8s typically with reaction
    # Empirically with MH=3.30: clip often ~1.5–2.5; full ~3.5–5+
    if melee_dur >= 3.0:
        return "full"
    return "clip"


def trap_boundaries(cycles: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Group cycles into trap-to-trap windows (start when melee has Trap)."""
    groups: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    for c in cycles:
        mel = abilities(c["melee"])
        if "Trap" in mel and cur:
            groups.append(cur)
            cur = [c]
        else:
            cur.append(c)
    if cur:
        groups.append(cur)
    return groups


def print_cycles(preset: str, cycles: list[dict[str, Any]], limit: int = 16) -> None:
    print(f"==== {preset}: {len(cycles)} weave visits ====")
    for n, c in enumerate(cycles[:limit]):
        rng = abilities(c["ranged"])
        mel = abilities(c["melee"])
        autos = sum(1 for _, k in c["ranged"] if k == "AUTO")
        mhs = sum(1 for _, k in c["melee"] if k == "MH")
        raptor = any(k == "Raptor" for _, k in c["melee"])
        style = classify_style(c["melee_dur"])
        dur = f"{c['melee_dur']:.2f}" if c["melee_dur"] is not None else "?"
        print(
            f"  C{n+1:02d} melee={dur}s style={style} autos={autos} mh={mhs} "
            f"raptor={raptor} | RNG {rng} | MEL {mel}"
        )


def match_normal_window(group: list[dict[str, Any]]) -> dict[str, Any]:
    """Compare one trap-to-trap group against UI W01-W04 sequence."""
    # UI expects 4 weaves per trap cycle ideally; sim may vary
    results = []
    for i, expected in enumerate(UI_NORMAL):
        if i >= len(group):
            results.append({"id": expected["id"], "status": "MISSING", "expected": expected})
            continue
        c = group[i]
        rng = abilities(c["ranged"])
        mel = abilities(c["melee"])
        style = classify_style(c["melee_dur"])
        raptor = any(k == "Raptor" for _, k in c["melee"])
        issues = []
        if rng != expected["ranged"]:
            issues.append(f"ranged {rng} != {expected['ranged']}")
        if mel != expected["melee"]:
            issues.append(f"melee {mel} != {expected['melee']}")
        if style != expected["style"]:
            issues.append(f"style {style} != {expected['style']} (dur={c['melee_dur']:.2f})")
        if raptor != expected["raptor"]:
            issues.append(f"raptor {raptor} != {expected['raptor']}")
        results.append(
            {
                "id": expected["id"],
                "status": "OK" if not issues else "MISMATCH",
                "issues": issues,
                "sim": {"ranged": rng, "melee": mel, "style": style, "dur": c["melee_dur"], "raptor": raptor},
                "expected": expected,
            }
        )
    extra = len(group) - len(UI_NORMAL)
    return {"matches": results, "extra_weaves": extra, "group_len": len(group)}


def analyze_max(cycles: list[dict[str, Any]]) -> None:
    print("\n---- Max weave pattern checks ----")
    short = 0
    with_raptor = 0
    multi_count = 0
    serpent_count = 0
    arcane_count = 0
    aimed_count = 0
    clip_count = 0
    full_count = 0
    for c in cycles:
        rng = abilities(c["ranged"])
        mel = abilities(c["melee"])
        style = classify_style(c["melee_dur"])
        if style == "clip":
            clip_count += 1
        else:
            full_count += 1
        if any(k == "Raptor" for _, k in c["melee"]):
            with_raptor += 1
        multi_count += rng.count("Multi")
        serpent_count += rng.count("Serpent")
        arcane_count += rng.count("Arcane")
        aimed_count += rng.count("Aimed")
        # Max: typically 1 Auto worth of ranged then clip melee
        autos = sum(1 for _, k in c["ranged"] if k == "AUTO")
        if autos <= 2:
            short += 1
    n = max(len(cycles), 1)
    print(f"  cycles={len(cycles)} clip={clip_count} full={full_count} raptor={with_raptor}")
    print(
        f"  ranged casts: Aimed={aimed_count} Arcane={arcane_count} "
        f"Multi={multi_count} Serpent={serpent_count}"
    )
    print(f"  short (<=2 autos before weave)={short}/{len(cycles)}")
    # Sample first 8 ability sequences
    print("  sample sequences:")
    for n, c in enumerate(cycles[:8]):
        print(
            f"    {abilities(c['ranged'])} -> {abilities(c['melee'])} "
            f"[{classify_style(c['melee_dur'])} {c['melee_dur']:.2f}s]"
        )


def main() -> None:
    for preset in ("max_weave", "normal_weave"):
        print(f"\nRunning {preset}...")
        logs = run(preset)
        ev = strip_rf(events(logs))
        cycles = weave_cycles(ev)
        print_cycles(preset, cycles)

        if preset == "normal_weave":
            print("\n---- Normal vs UI W01-W04 (trap-to-trap groups) ----")
            groups = trap_boundaries(cycles)
            # Prefer groups that start with Trap
            scored = []
            for gi, g in enumerate(groups):
                if not g:
                    continue
                mel0 = abilities(g[0]["melee"])
                if "Trap" not in mel0:
                    continue
                report = match_normal_window(g)
                ok = sum(1 for m in report["matches"] if m["status"] == "OK")
                scored.append((ok, gi, g, report))
            scored.sort(reverse=True)
            print(f"  trap-started groups: {len(scored)}")
            for ok, gi, g, report in scored[:4]:
                print(f"\n  Group#{gi} len={report['group_len']} exact_OK={ok}/4 extra={report['extra_weaves']}")
                for m in report["matches"]:
                    if m["status"] == "OK":
                        print(f"    {m['id']}: OK {m['sim']}")
                    elif m["status"] == "MISSING":
                        print(f"    {m['id']}: MISSING in sim group")
                    else:
                        print(f"    {m['id']}: MISMATCH {m['issues']}")
                        print(f"         sim={m['sim']}")

            # Also print raw trap-to-trap ability chains for first few
            print("\n---- Raw trap-to-trap chains ----")
            shown = 0
            for gi, g in enumerate(groups):
                if not g or "Trap" not in abilities(g[0]["melee"]):
                    continue
                chain = []
                for c in g:
                    chain.append(
                        f"{abilities(c['ranged'])}/{abilities(c['melee'])}"
                        f"[{classify_style(c['melee_dur'])}]"
                    )
                print(f"  G{gi}: " + " => ".join(chain))
                shown += 1
                if shown >= 6:
                    break

        if preset == "max_weave":
            analyze_max(cycles)


if __name__ == "__main__":
    main()
