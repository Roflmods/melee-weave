"""Bridge between the webapp and the local wowsims hunter simulator exe.

The exe at http://localhost:3333 speaks binary protobuf only. This server:
  - loads the .proto schema (compiled to backend/proto.pb),
  - converts JSON <-> protobuf for /raidSimAsync, /simlParse,
  - inlines SIML `use` lines so rotations can be parsed as single files,
  - extracts weapon lists from the served item database for swing-timer tinkering.

Run: .venv/Scripts/python.exe backend/server.py  (serves http://localhost:8787)
"""

import json
import re
import sys
import threading
import time
import uuid
from pathlib import Path

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from google.protobuf import descriptor_pb2, descriptor_pool, json_format, message_factory

ROOT = Path(__file__).resolve().parent
REFERENCE = ROOT.parent / "REFERENCE FILES DO NOT CHANGE"
APLS_DIR = REFERENCE / "ui" / "specs" / "hunter" / "dps" / "apls"
BUILDS_DIR = REFERENCE / "ui" / "specs" / "hunter" / "dps"
SIM_HOST = "http://localhost:3333"

pool = descriptor_pool.DescriptorPool()
fdset = descriptor_pb2.FileDescriptorSet()
fdset.ParseFromString((ROOT / "proto.pb").read_bytes())
for fdp in fdset.file:
    try:
        pool.Add(fdp)
    except Exception:
        pass  # already registered

Msg = message_factory.GetMessageClass


def msg_class(full_name: str):
    desc = pool.FindMessageTypeByName(full_name)
    return message_factory.GetMessageClass(desc)


RaidSimRequest = msg_class("proto.RaidSimRequest")
RaidSimResult = msg_class("proto.RaidSimResult")
SimlParseRequest = msg_class("proto.SimlParseRequest")
SimlParseResult = msg_class("proto.SimlParseResult")
AsyncAPIResult = msg_class("proto.AsyncAPIResult")
ProgressMetrics = msg_class("proto.ProgressMetrics")

app = FastAPI(title="Hunter Weave Lab bridge")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

client = httpx.Client(timeout=600)

# ---------------------------------------------------------------- SIML bundling

USE_RE = re.compile(r'^\s*use\s+"([^"]+\.siml)"(?:\s+with\s+(.+))?\s*$')


def resolve_siml_path(from_file: Path, target: str) -> Path:
    if target.startswith("../"):
        return (from_file.parent / target).resolve()
    return (from_file.parent / target).resolve()


def norm_var(name: str) -> str:
    """$shoot_spot / ${Shoot spot} -> 'shoot spot'."""
    return re.sub(r"[_\s]+", " ", name.strip().lstrip("$").strip("{}").lower()).strip()


def apply_with_overrides(text: str, overrides: str, collected: list):
    """A `use ... with $a = v and $b = v` line replaces each named var's whole definition.

    The replacement line cannot stay where the original definition was: its expression may name
    variables the including file defines later. So the override is collected and re-inserted
    after every var definition, just before the first section of the final bundle.
    """
    parts = re.split(r"\s+and\s+(?=\$)", overrides)
    lines = text.splitlines()
    for part in parts:
        m = re.match(r"\$(\S+?)\s*=\s*(.+)", part.strip())
        if not m:
            continue
        var, expr = m.group(1), m.group(2).strip()
        want = norm_var(var)
        start = None
        for i, line in enumerate(lines):
            dm = re.match(r"^var\s+\$\{?([^}=]+?)\}?\s*=", line.strip())
            if dm and norm_var(dm.group(1)) == want:
                start = i
                break
        if start is None:
            raise ValueError(f"with-override target var not found: {var}")
        end = start + 1
        while end < len(lines) and (lines[end].startswith((" ", "\t")) or lines[end].strip() == ""):
            if lines[end].strip() == "" and end + 1 < len(lines) and not lines[end + 1].startswith((" ", "\t")):
                break
            end += 1
        defined_name = re.match(r"^var\s+\$\{?([^}=]+?)\}?\s*=", lines[start].strip()).group(1)
        del lines[start:end]
        collected.append(f"var ${{{defined_name.strip('{} ')}}} = {expr}")
    return "\n".join(lines)


def bundle_siml(file: Path, _seen: set | None = None, _collected: list | None = None, _top: bool = True) -> str:
    """Inline every `use` line, then reorder so the exe's single-file /simlParse accepts the text.

    The parser wants all `var`/`def` lines before any section (prepull/priority/groups), and a
    `use ... with $x = e` override's expression may name vars the including file defines later,
    so overrides are re-inserted after every var they reference.
    """
    seen = _seen if _seen is not None else set()
    collected = _collected if _collected is not None else []
    text = file.read_text(encoding="utf-8")
    out = []
    for line in text.splitlines():
        s = line.strip()
        if not _top and (s == "siml 1" or re.match(r"^spec\s+\w+\s*$", s)):
            continue  # preambles only appear once, in the main file
        m = USE_RE.match(line)
        if not m:
            out.append(line)
            continue
        target = resolve_siml_path(file, m.group(1))
        if target in seen:
            continue  # include each file once
        seen.add(target)
        used = bundle_siml(target, seen, collected, _top=False)
        if m.group(2):
            used = apply_with_overrides(used, m.group(2), collected)
        out.append(f"// inlined from {m.group(1)}")
        out.extend(used.splitlines())

    if not _top:
        return "\n".join(out)

    # Full reorder: preamble, vars (overrides after their references), defs, sections.
    var_blocks, def_lines, sections, preamble = [], [], [], []
    # with-clause overrides were pulled out of their files; re-enter them into the var set.
    var_blocks = [[line] for line in collected] + var_blocks
    i = 0
    ls = out
    while i < len(ls):
        line = ls[i]
        s = line.strip()
        if s == "siml 1" or re.match(r"^spec\s+\w+\s*$", s):
            preamble.append(line); i += 1; continue
        if line.startswith("var "):
            block = [line]; i += 1
            while i < len(ls) and (ls[i].startswith((" ", "\t")) or (ls[i].strip() == "" and i + 1 < len(ls) and ls[i + 1].startswith((" ", "\t")))):
                block.append(ls[i]); i += 1
            var_blocks.append(block); continue
        if line.startswith("def "):
            block = [line]; i += 1
            while i < len(ls) and (ls[i].startswith((" ", "\t")) or (ls[i].strip() == "" and i + 1 < len(ls) and ls[i + 1].startswith((" ", "\t")))):
                block.append(ls[i]); i += 1
            def_lines.extend(block); continue
        sections.append(line); i += 1

    def vname(block):
        return re.match(r"var\s+\$\{?([^}=]+?)\}?\s*=", block[0]).group(1).strip("{} ").lower().replace("_", " ")

    ordered, placed = [], set()
    for block in var_blocks:
        name = vname(block)
        if name in placed:
            continue
        refs = {m.group(1).lower().replace("_", " ") for m in re.finditer(r"\$(\w+)", "\n".join(block))}
        for ref in refs:
            for other in var_blocks:
                on = vname(other)
                if on == ref and on not in placed:
                    ordered.append(other); placed.add(on)
        if name not in placed:
            ordered.append(block); placed.add(name)

    return "\n".join(preamble + [l for b in ordered for l in b] + def_lines + [""] + sections)


# ---------------------------------------------------------------- sim exe client

def exe_post(endpoint: str, body: bytes) -> bytes:
    r = client.post(SIM_HOST + endpoint, content=body, headers={"Content-Type": "application/x-protobuf"})
    r.raise_for_status()
    return r.content


def parse_siml(text: str, name: str = "rotation.apl.siml") -> dict:
    req = SimlParseRequest(path=name, text=text)
    resp = exe_post("/simlParse", req.SerializeToString())
    result = SimlParseResult()
    result.ParseFromString(resp)
    if result.error:
        raise ValueError(f"SIML parse error: {result.error}")
    diags = [
        {"line": d.start_line, "col": d.start_col, "warning": d.warning, "code": d.code, "message": d.message}
        for d in result.diagnostics
    ]
    settings = json_format.MessageToDict(result.settings, preserving_proto_field_name=False)
    rotation = (settings.get("player") or {}).get("rotation")
    return {"rotation": rotation, "diagnostics": diags}


# ---------------------------------------------------------------- weapon database

_weapons_cache = None
_weapons_lock = threading.Lock()


def load_weapons() -> dict:
    global _weapons_cache
    if _weapons_cache is not None:
        return _weapons_cache
    with _weapons_lock:
        if _weapons_cache is not None:
            return _weapons_cache
        r = client.get(SIM_HOST + "/forever/assets/database/db.json")
        r.raise_for_status()
        db = r.json()
        weapons = {"ranged": [], "mainHand": [], "offHand": []}
        items = db.get("items", db)
        it = items.values() if isinstance(items, dict) else items
        for item in it:
            wt = item.get("weaponType", 0)
            speed = item.get("weaponSpeed", 0)
            if not wt or not speed:
                continue
            entry = {
                "id": item.get("id"),
                "name": item.get("name"),
                "weaponType": wt,
                "handType": item.get("handType", 0),
                "rangedWeaponType": item.get("rangedWeaponType", 0),
                "speed": speed,
                "ilvl": item.get("ilvl", 0),
                "phase": item.get("phase", 0),
                "quality": item.get("quality", 0),
                "dmgMin": item.get("weaponDamageMin", 0),
                "dmgMax": item.get("weaponDamageMax", 0),
            }
            # WeaponType: 1..6 melee families, 8..11 ranged (Bow/Gun/Crossbow/Thrown/Idol/etc.)
            if wt in (8, 9, 10, 11, 20):
                weapons["ranged"].append(entry)
            else:
                weapons["mainHand"].append(entry)
                if item.get("handType", 0) in (1, 2):  # one-hand / main-hand usable off hand
                    weapons["offHand"].append(entry)
        # newest/most relevant first
        for lst in weapons.values():
            lst.sort(key=lambda e: (-e["ilvl"], e["name"]))
        _weapons_cache = weapons
        return weapons


# ---------------------------------------------------------------- API

BASE = json.loads((ROOT / "data" / "base_settings.json").read_text())

PRESETS = [
    {"id": "max_weave", "name": "Melee Weave (Max)", "file": "apls/default.apl.siml", "kind": "apl"},
    {"id": "normal_weave", "name": "Melee Weave (Normal)", "file": "apls/normal_weave.apl.siml", "kind": "apl"},
    {"id": "clean_weave", "name": "Clean Weave", "file": "apls/clean_weave.apl.siml", "kind": "apl"},
    {"id": "melee", "name": "Melee", "file": "apls/melee.apl.siml", "kind": "apl"},
    {"id": "turret", "name": "Turret", "file": "apls/turret.apl.siml", "kind": "apl"},
    {"id": "simple", "name": "Simple (UI default)", "kind": "simple",
     "rotation": {"type": "TypeSimple", "simple": {"specRotationJson": json.dumps({"useMulti": True, "useArcane": True, "playstyle": "Weave", "pullRange": 25})}}},
]


@app.get("/api/health")
def health():
    try:
        r = client.get(SIM_HOST + "/version", timeout=5)
        return {"ok": True, "simVersion": r.json()}
    except Exception as e:
        raise HTTPException(503, f"sim exe unreachable: {e}")


@app.get("/api/base")
def base_settings():
    return BASE


@app.get("/api/presets")
def presets():
    return PRESETS


@app.get("/api/preset-siml/{preset_id}")
def preset_siml(preset_id: str):
    preset = next((p for p in PRESETS if p["id"] == preset_id), None)
    if not preset or "file" not in preset:
        raise HTTPException(404, "no siml for preset")
    path = BUILDS_DIR / preset["file"]
    return {"text": path.read_text(encoding="utf-8"), "bundled": bundle_siml(path)}


@app.post("/api/siml/parse")
def siml_parse(body: dict):
    """Parse a rotation SIML (preset id or raw text) into an APLRotation JSON."""
    if "text" in body:
        bundled = body["text"]
    else:
        preset = next((p for p in PRESETS if p["id"] == body.get("preset")), None)
        if not preset or "file" not in preset:
            raise HTTPException(404, "unknown preset")
        bundled = bundle_siml(BUILDS_DIR / preset["file"])
    try:
        return parse_siml(bundled)
    except Exception as e:
        raise HTTPException(400, str(e))


@app.get("/api/weapons")
def weapons():
    try:
        return load_weapons()
    except Exception as e:
        raise HTTPException(502, f"could not load item db: {e}")


def build_request(cfg: dict):
    """cfg: {rotation, iterations, seed, playerOverrides, encounterOverrides, fightLog}"""
    player = json.loads(json.dumps(BASE["player"]))
    player["rotation"] = cfg["rotation"]
    player.update(cfg.get("playerOverrides") or {})
    # equipment slot overrides: {slotIndex: {id, enchant}}
    for slot, item in (cfg.get("equipmentOverrides") or {}).items():
        slot = int(slot)
        while len(player["equipment"]["items"]) <= slot:
            player["equipment"]["items"].append({})
        player["equipment"]["items"][slot] = item
    encounter = json.loads(json.dumps(BASE["encounter"]))
    encounter.update(cfg.get("encounterOverrides") or {})
    sim_options = {
        "iterations": int(cfg.get("iterations", 5000)),
        "randomSeed": int(cfg.get("seed", 1234567)),
        "debugFirstIteration": True,
    }
    return {
        "requestId": str(uuid.uuid4()),
        "raid": {
            "parties": [{"players": [player], "buffs": {}}],
            "buffs": cfg.get("raidBuffs") or BASE["raidBuffs"],
            "debuffs": cfg.get("debuffs") or BASE["debuffs"],
        },
        "encounter": encounter,
        "simOptions": sim_options,
        "type": "SimTypeIndividual",
    }


def run_sim_sync(request_msg) -> dict:
    body = exe_post("/raidSim", request_msg.SerializeToString())
    result = RaidSimResult()
    result.ParseFromString(body)
    return json_format.MessageToDict(result, preserving_proto_field_name=False, always_print_fields_with_no_presence=True)


def run_sim_async(request_msg) -> dict:
    rid = request_msg.request_id
    body = exe_post(f"/raidSimAsync?requestId={rid}", request_msg.SerializeToString())
    ar = AsyncAPIResult()
    ar.ParseFromString(body)
    progress_id = ar.progress_id
    last = None
    for _ in range(100000):
        resp = exe_post("/asyncProgress", AsyncAPIResult(progress_id=progress_id).SerializeToString())
        if resp:
            pm = ProgressMetrics()
            pm.ParseFromString(resp)
            last = pm
            if pm.HasField("final_raid_result"):
                break
        else:
            time.sleep(0.05)
        time.sleep(0.05)
    if last is None or not last.HasField("final_raid_result"):
        raise RuntimeError("sim did not finish")
    result = last.final_raid_result
    out = json_format.MessageToDict(result, preserving_proto_field_name=False, always_print_fields_with_no_presence=True)
    out["completed_iterations"] = last.completed_iterations
    out["total_iterations"] = last.total_iterations
    return out


@app.post("/api/sim")
def sim(cfg: dict):
    """Run one rotation. Returns {result: RaidSimResult json} or {error}."""
    try:
        req_json = build_request(cfg)
        req = RaidSimRequest()
        json_format.ParseDict(req_json, req)
    except Exception as e:
        raise HTTPException(400, f"bad request: {e}")
    try:
        result = run_sim_async(req)
    except Exception as e:
        raise HTTPException(502, f"sim failed: {e}")
    if result.get("error"):
        return JSONResponse({"error": result["error"]}, status_code=400)
    return {"result": result, "request": req_json}


from concurrent.futures import ThreadPoolExecutor

_executor = ThreadPoolExecutor(max_workers=8)


@app.post("/api/sim/batch")
def sim_batch(cfg: dict):
    """Run several single-iteration sims with different seeds, each fully logged.

    cfg is one rotation config; 'runs' (default 12) gives the number of logged fights.
    Returns [{seed, dps, logs}] for timeline and swing-alignment analysis.
    """
    runs = int(cfg.get("runs", 12))
    base_seed = int(cfg.get("seed", 1234567))

    def one(i: int):
        try:
            c = dict(cfg)
            c["iterations"] = 1
            c["seed"] = base_seed + i
            req = RaidSimRequest()
            json_format.ParseDict(build_request(c), req)
            result = run_sim_async(req)
            if result.get("error"):
                return {"seed": c["seed"], "error": result["error"].get("message", "error")}
            dps = result["raidMetrics"]["parties"][0]["players"][0]["dps"]["avg"]
            return {"seed": c["seed"], "dps": dps, "logs": result.get("logs", ""),
                    "duration": result.get("avgIterationDuration", 0)}
        except Exception as e:
            return {"seed": base_seed + i, "error": str(e)}

    return {"runs": list(_executor.map(one, range(runs)))}


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8787
    uvicorn.run(app, host="127.0.0.1", port=port)
