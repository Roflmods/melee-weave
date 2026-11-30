"""Dump raw Forever weave timelines for test gearset."""
from __future__ import annotations

import json
import re
import urllib.request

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
        "iterations": 40,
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


def dump(preset: str, t0: float = 18.0, t1: float = 70.0) -> None:
    logs = run(preset)
    print(f"==== {preset} raw timeline {t0}-{t1} ====")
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
            label = "WALK IN" if to < fr else "WALK OUT"
            print(f"{t:7.2f}  {label}  {fr:.1f}->{to:.1f}")
            continue
        if "OtherID: 4" in rest:
            print(f"{t:7.2f}  AUTO")
            continue
        if "OtherID: 3" in rest:
            print(f"{t:7.2f}  MH")
            continue
        if "OtherID: 20" in rest or "ItemID" in rest:
            continue
        sm = re.search(r"SpellID: (\d+)", rest)
        if not sm:
            continue
        name = SPELL.get(int(sm.group(1)), f"id{sm.group(1)}")
        print(f"{t:7.2f}  {name}")


if __name__ == "__main__":
    dump("normal_weave", 18, 75)
    print()
    dump("max_weave", 18, 55)
