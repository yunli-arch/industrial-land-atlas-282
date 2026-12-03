"""Build the self-contained atlas from the source panel and projected shapefiles."""
import csv
import json
import math
import shutil
import sys
from collections import defaultdict
from pathlib import Path
from struct import unpack_from


def read_shapes(path, tolerance):
    data = path.read_bytes()
    offset = 100
    while offset < len(data):
        _, words = unpack_from(">II", data, offset)
        offset += 8
        record = memoryview(data)[offset:offset + words * 2]
        offset += words * 2
        shape_type, = unpack_from("<i", record)
        if not shape_type:
            yield []
            continue
        part_count, point_count = unpack_from("<II", record, 36)
        starts = list(unpack_from(f"<{part_count}I", record, 44)) + [point_count]
        start = 44 + part_count * 4
        rings = []
        for first, end in zip(starts, starts[1:]):
            points = [unpack_from("<dd", record, start + 16 * i) for i in range(first, end)]
            points = simplify(points, tolerance)
            if len(points) > (3 if shape_type == 5 else 1):
                rings.append([round(v / 500) for point in points for v in point])
        yield rings


def simplify(points, tolerance):
    if len(points) < 5:
        return points
    keep = {0, len(points) - 1}
    tasks = [(0, len(points) - 1)]
    while tasks:
        first, end = tasks.pop()
        ax, ay = points[first]
        bx, by = points[end]
        dx, dy = bx - ax, by - ay
        length = dx * dx + dy * dy
        farthest, maximum = None, tolerance * tolerance
        for i in range(first + 1, end):
            px, py = points[i]
            x, y = px - ax, py - ay
            t = min(1, max(0, (x * dx + y * dy) / length)) if length else 0
            distance = (x - dx * t) ** 2 + (y - dy * t) ** 2
            if distance > maximum:
                farthest, maximum = i, distance
        if farthest is not None:
            keep.add(farthest)
            tasks.extend([(first, farthest), (farthest, end)])
    return [points[i] for i in sorted(keep)]


def read_dbf(path):
    data = path.read_bytes()
    count, start, size = unpack_from("<IHH", data, 4)
    widths = [data[i + 16] for i in range(32, start - 1, 32)]
    for i in range(count):
        position = start + i * size + 1
        fields = []
        for width in widths:
            fields.append(data[position:position + width].strip().decode("gb18030"))
            position += width
        yield fields


def province_key(name):
    for suffix in ("壮族自治区", "回族自治区", "维吾尔自治区", "自治区", "特别行政区", "回族", "省", "市"):
        if name.endswith(suffix):
            return name[:-len(suffix)]
    return name


def centroid(ring):
    coordinates = list(zip(ring[::2], ring[1::2]))
    area = x_sum = y_sum = 0
    for (x1, y1), (x2, y2) in zip(coordinates, coordinates[1:] + coordinates[:1]):
        cross = x1 * y2 - x2 * y1
        area += cross
        x_sum += (x1 + x2) * cross
        y_sum += (y1 + y2) * cross
    return abs(area), [round(x_sum / (3 * area)), round(y_sum / (3 * area))] if area else coordinates[0]


def load_panel(path):
    grouped = defaultdict(list)
    with path.open(encoding="gb18030", newline="") as handle:
        for row in csv.DictReader(handle):
            grouped[int(row["id"])].append(row)
    result = []
    for identifier, rows in sorted(grouped.items()):
        rows.sort(key=lambda row: int(row["year"]))
        assert [int(r["year"]) for r in rows] == list(range(2007, 2022)), identifier
        names = {(r["city"], r["shengname"], r["quyu"]) for r in rows}
        assert len(names) == 1, names
        name, province, region = names.pop()
        series = [[float(r["cbh3ua1w"]), float(r["tfpsfa1"])] for r in rows]
        assert all(math.isfinite(n) for pair in series for n in pair)
        result.append({"id": identifier, "name": name, "province": province, "region": region, "series": series})
    assert len(result) == 282
    return result


def assemble(boundaries, data, directory):
    cities = load_panel(data)
    lookup = {(province_key(c["province"]), c["name"]): c for c in cities}
    layers = {}
    prefix = {"city": "市（等积投影）", "province": "省（等积投影）", "country": "国界", "sea": "九段线"}
    matched = set()
    for layer, stem in prefix.items():
        source = boundaries / (stem + ".shp")
        shapes = list(read_shapes(source, 1800 if layer != "sea" else 350))
        if layer == "city":
            features = []
            attributes = list(read_dbf(source.with_suffix(".dbf")))
            for fields, rings in zip(attributes, shapes, strict=True):
                if not rings:
                    continue
                province, code, name = fields[1:4]
                city = lookup.get((province_key(province), name))
                center = max((centroid(r) for r in rings), key=lambda pair: pair[0])[1]
                if city:
                    city["center"] = center
                    city["code"] = code
                    assert city["id"] not in matched, city
                    matched.add(city["id"])
                features.append([city["id"] if city else None, rings])
            layers[layer] = features
        elif layer == "province":
            names = [fields[1] for fields in read_dbf(source.with_suffix(".dbf"))]
            layers[layer] = [[name, max((centroid(r) for r in f), key=lambda pair: pair[0])[1], f]
                             for name, f in zip(names, shapes, strict=True) if f]
        else:
            layers[layer] = [ring for feature in shapes for ring in feature]
    missing = [c["name"] for c in cities if c["id"] not in matched]
    print("Matched city polygons:", len(matched), "Missing:", missing)
    assert not missing, missing
    comparison = defaultdict(int)
    for city in cities:
        start, end = city["series"][0], city["series"][-1]
        comparison[(end[0] > start[0], end[1] > start[1])] += 1
    assert comparison == {(False, True): 163, (True, True): 64, (False, False): 34, (True, False): 21}
    data_directory = directory / "data"
    data_directory.mkdir(exist_ok=True)
    for name, value in [("city-series.json", cities), ("boundaries-albers.json", layers)]:
        payload = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        (data_directory / name).write_text(payload + "\n", encoding="utf-8")


def build(directory, output=None):
    data_directory = directory / "data"
    cities = json.loads((data_directory / "city-series.json").read_text(encoding="utf-8"))
    layers = json.loads((data_directory / "boundaries-albers.json").read_text(encoding="utf-8"))
    reference_places = json.loads((data_directory / "reference-places.json").read_text(encoding="utf-8"))
    document = (directory / "page.html").read_text(encoding="utf-8")
    document = document.replace("/* INLINE_CSS */", (directory / "style.css").read_text(encoding="utf-8"))
    document = document.replace("/* STORY_CSS */", (directory / "story.css").read_text(encoding="utf-8"))
    document = document.replace("/* CONNECTIONS_CSS */", (directory / "connections.css").read_text(encoding="utf-8"))
    payload = json.dumps({"cities": cities, "layers": layers, "referencePlaces": reference_places}, ensure_ascii=False, separators=(",", ":"))
    document = document.replace("/* INLINE_DATA */", "const atlasData = " + payload.replace("<", "\\u003c") + ";")
    document = document.replace("/* INLINE_JS */", (directory / "app.js").read_text(encoding="utf-8"))
    document = document.replace("/* SPACE_JS */", (directory / "space.js").read_text(encoding="utf-8"))
    document = document.replace("/* STORY_JS */", (directory / "story.js").read_text(encoding="utf-8"))
    document = document.replace("/* CONNECTIONS_JS */", (directory / "connections.js").read_text(encoding="utf-8"))
    target = directory / "dist" / "index.html"
    target.parent.mkdir(exist_ok=True)
    target.write_text(document, encoding="utf-8")
    if output:
        shutil.copyfile(target, output)


if __name__ == "__main__":
    directory = Path(__file__).resolve().parent
    if len(sys.argv) in (3, 4):
        assemble(Path(sys.argv[1]), Path(sys.argv[2]), directory)
    elif len(sys.argv) != 1:
        raise SystemExit("Usage: python build.py [boundary_directory city_csv [html_output]]")
    build(directory, sys.argv[3] if len(sys.argv) == 4 else None)
