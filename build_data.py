"""
Rebuilds data/routes.json and data/stops.json from a local checkout of
https://github.com/ngsiolei/macau-bus-data

Usage:
    git clone --depth 1 https://github.com/ngsiolei/macau-bus-data
    python3 scripts/build_data.py macau-bus-data data
"""
import json, glob, math, os, sys

SRC = sys.argv[1] if len(sys.argv) > 1 else "macau-bus-data"
OUT_DIR = sys.argv[2] if len(sys.argv) > 2 else "data"

with open(os.path.join(SRC, "routes.json")) as f:
    routes_meta = json.load(f)
with open(os.path.join(SRC, "stops.json")) as f:
    all_stops = json.load(f)

def rdp(points, epsilon):
    if len(points) < 3:
        return points
    def perp_dist(pt, a, b):
        (x, y), (x1, y1), (x2, y2) = pt, a, b
        dx, dy = x2 - x1, y2 - y1
        if dx == 0 and dy == 0:
            return math.hypot(x - x1, y - y1)
        t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)
        t = max(0, min(1, t))
        px, py = x1 + t * dx, y1 + t * dy
        return math.hypot(x - px, y - py)
    dmax, idx = 0, 0
    for i in range(1, len(points) - 1):
        d = perp_dist(points[i], points[0], points[-1])
        if d > dmax:
            dmax, idx = d, i
    if dmax > epsilon:
        left = rdp(points[:idx + 1], epsilon)
        right = rdp(points[idx:], epsilon)
        return left[:-1] + right
    return [points[0], points[-1]]

route_geoms = {}
for fn in sorted(glob.glob(os.path.join(SRC, "geojson", "*.json"))):
    code = os.path.splitext(os.path.basename(fn))[0]
    with open(fn) as f:
        gj = json.load(f)
    paths = []
    for feat in gj.get("features", []):
        geom = feat.get("geometry", {})
        t = geom.get("type")
        if t == "LineString":
            paths.append(geom["coordinates"])
        elif t == "MultiLineString":
            for c in geom["coordinates"]:
                paths.append(c)
    route_geoms[code] = paths

EPS_DEG = 0.00008  # ~9m tolerance, keeps street-level shape at high zoom

meta_by_code = {r["code"]: r for r in routes_meta}

# stop -> set of route codes serving it (built while walking each route's directions)
stop_routes = {}

out_routes = []
for code in sorted(route_geoms.keys(), key=lambda c: (len(c), c)):
    paths = route_geoms[code]
    simp_paths = []
    for path in paths:
        pts = [(c[0], c[1]) for c in path]          # (lng, lat)
        simp = rdp(pts, EPS_DEG)
        simp_paths.append([[round(lat, 6), round(lng, 6)] for lng, lat in simp])  # store as [lat, lng] for Leaflet

    meta = meta_by_code.get(code, {})
    agency = meta["agencies"][0].get("namePor", "") if meta.get("agencies") else ""

    direction_groups = []
    for d in meta.get("directions", []):
        grp = []
        for s in d.get("stops", []):
            pc = s.get("parentCode")
            grp.append({
                "code": pc,
                "cht": s.get("nameCht", ""),
                "por": s.get("namePor", ""),
                "lat": s["lat"], "lng": s["lng"]
            })
            stop_routes.setdefault(pc, set()).add(code)
        direction_groups.append({
            "name": d.get("nameCht", "") + " / " + d.get("namePor", ""),
            "stops": grp
        })

    out_routes.append({
        "code": code,
        "cht": meta.get("nameCht", ""),
        "por": meta.get("namePor", ""),
        "agency": agency,
        "paths": simp_paths,
        "directions": direction_groups
    })

# unique physical stops, deduplicated by parentCode
seen = {}
for s in all_stops:
    pc = s["parentCode"]
    if pc not in seen:
        seen[pc] = s

out_stops = []
for pc, s in seen.items():
    out_stops.append({
        "code": pc,
        "cht": s.get("nameCht", ""),
        "por": s.get("namePor", ""),
        "lat": s["lat"], "lng": s["lng"],
        "routes": sorted(stop_routes.get(pc, []), key=lambda c: (len(c), c))
    })

# overall bounds
all_lats = [p[0] for r in out_routes for path in r["paths"] for p in path]
all_lngs = [p[1] for r in out_routes for path in r["paths"] for p in path]
bounds = [[min(all_lats), min(all_lngs)], [max(all_lats), max(all_lngs)]]

with open(os.path.join(OUT_DIR, "routes.json"), "w") as f:
    json.dump({"bounds": bounds, "routes": out_routes}, f, separators=(",", ":"), ensure_ascii=False)
with open(os.path.join(OUT_DIR, "stops.json"), "w") as f:
    json.dump(out_stops, f, separators=(",", ":"), ensure_ascii=False)

print("routes.json:", os.path.getsize(os.path.join(OUT_DIR, "routes.json")), "bytes,", len(out_routes), "routes")
print("stops.json:", os.path.getsize(os.path.join(OUT_DIR, "stops.json")), "bytes,", len(out_stops), "stops")
print("bounds:", bounds)
