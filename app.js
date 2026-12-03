"use strict";

const {cities, layers, referencePlaces} = atlasData;
const years = Array.from({length: 15}, (_, index) => 2007 + index);
const byId = new Map(cities.map(city => [city.id, city]));
const orderedCities = [...cities].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
const byName = new Map(cities.map(city => [city.name, city]));
const regions = {"all": "全国", "1": "东部", "2": "东北", "3": "中部", "4": "西部"};
const state = {
  year: 2021, region: "all", start: 2007, end: 2021, category: "all",
  selected: byName.get("苏州市").id, compare: byName.get("深圳市").id, hover: null,
  view: {zoom: 1, x: 0, y: 0}, changeView: {zoom: 1, x: 0, y: 0}
};
const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const format = number => number.toFixed(3).replace("-", "−");
const signed = number => (number > 0 ? "+" : "") + format(number);
const dataAt = (city, year) => city.series[year - years[0]];
const value = (city, metric) => dataAt(city, state.year)[metric];
const empty = "#1d3548";
const dimmed = "#253c4d";
const lineColors = ["#69e1eb", "#ffc176"];
const mapHome = [-420, 7810];
const mapSpan = [9800, 8150];
const landClasses = [
  ["#8c70b0", "< 0"], ["#f5f1e6", "= 0"], ["#f5dfb6", "(0, 0.15)"],
  ["#dbaa70", "[0.15, 0.45)"], ["#bf7848", "[0.45, 1.05)"], ["#a65333", "≥ 1.05"]
];
const tfpClasses = [
  ["#58528c", "< 0.61"], ["#597aa7", "[0.61, 0.79)"], ["#548e9a", "[0.79, 0.96)"],
  ["#7db8ad", "[0.96, 1.15)"], ["#c1e1c8", "≥ 1.15"]
];
const categoryInfo = {
  downUp: ["价差↓ · ITFP↑", "#177b67"],
  upUp: ["价差↑ · ITFP↑", "#2c69a4"],
  downDown: ["价差↓ · ITFP↓", "#82629c"],
  upDown: ["价差↑ · ITFP↓", "#bd5b2d"],
  same: ["至少一项持平", "#6d7974"]
};

function metricColor(number, metric) {
  if (metric === 0) {
    const index = number < 0 ? 0 : number === 0 ? 1 : number < .15 ? 2 : number < .45 ? 3 : number < 1.05 ? 4 : 5;
    return landClasses[index][0];
  }
  const index = [.61, .79, .96, 1.15].filter(bound => number >= bound).length;
  return tfpClasses[index][0];
}

function changeOf(city) {
  const first = dataAt(city, state.start);
  const last = dataAt(city, state.end);
  const x = last[0] - first[0];
  const y = last[1] - first[1];
  const group = x === 0 || y === 0 ? "same" : x < 0 ? (y > 0 ? "downUp" : "downDown") : (y > 0 ? "upUp" : "upDown");
  return {x, y, group};
}

function inRegion(city) {
  return state.region === "all" || city.region === state.region;
}

function option(label, value) {
  const element = document.createElement("option");
  element.value = value;
  element.textContent = label;
  return element;
}

function item(color, label) {
  const wrapper = document.createElement("span");
  const swatch = document.createElement("i");
  swatch.className = "swatch";
  swatch.style.background = color;
  wrapper.append(swatch, document.createTextNode(label));
  return wrapper;
}

function legend(id, entries) {
  $(id).replaceChildren(...entries.map(([color, label]) => item(color, label)));
}

legend("land-legend", [...landClasses, [empty, "样本外"]]);
legend("tfp-legend", [...tfpClasses, [empty, "样本外"]]);
for (const [id, unit] of [["land-legend", "原指标值"], ["tfp-legend", "无量纲指数"]]) {
  const label = document.createElement("strong");
  label.className = "legend-unit";
  label.textContent = unit;
  $(id).prepend(label);
}
for (const id of ["land-map", "tfp-map", "change-map"]) {
  const wrap = $(id).parentElement;
  const scale = document.createElement("span");
  scale.className = "map-scale";
  wrap.append(scale);
  const attribution = document.createElement("p");
  attribution.className = "map-source";
  attribution.textContent = "2019 市域 · WGS84 / Albers 等积 · 底图参考 GS(2019)1822 号";
  wrap.closest("article").append(attribution);
}
$("city-list").append(...orderedCities.map(city => option(city.province, city.name)));
$("primary").append(...orderedCities.map(city => option(city.name, city.id)));
$("compare").append(option("无对照城市", ""), ...orderedCities.map(city => option(city.name, city.id)));
for (const control of ["start", "end"]) {
  $(control).append(...years.map(year => option(year, year)));
}
text("geo-note", "282 个样本城市按省份和城市名称与 2019 年固定市域边界连接。底图与注记采用 WGS84 基准的 Albers 等积投影。深灰表示样本外区域，筛选时其他地区淡出。");
text("geo-source", "2019 年边界资料以自然资源部标准地图 GS(2019)1822 号为参考。");

function projectAlbers(lon, lat) {
  const radians = Math.PI / 180;
  const a = 6378137, e2 = .0066943799901413165, e = Math.sqrt(e2);
  const q = phi => {
    const s = Math.sin(phi);
    return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e));
  };
  const m2 = phi => Math.cos(phi) ** 2 / (1 - e2 * Math.sin(phi) ** 2);
  const p1 = 25 * radians, p2 = 47 * radians;
  const n = (m2(p1) - m2(p2)) / (q(p2) - q(p1));
  const c = m2(p1) + n * q(p1);
  const r0 = a * Math.sqrt(c) / n;
  const theta = n * (lon - 105) * radians;
  const r = a * Math.sqrt(c - n * q(lat * radians)) / n;
  return [r * Math.sin(theta) / 500, (r0 - r * Math.cos(theta)) / 500];
}

const baseLabels = referencePlaces.map(({name, lon, lat}) => ({name, position: projectAlbers(lon, lat)}));

function path(rings, closed = true) {
  const result = new Path2D();
  for (const coordinates of rings) {
    result.moveTo(coordinates[0], -coordinates[1]);
    for (let i = 2; i < coordinates.length; i += 2) {
      result.lineTo(coordinates[i], -coordinates[i + 1]);
    }
    if (closed) result.closePath();
  }
  return result;
}

const cityShapes = layers.city.map(([id, rings]) => ({id, shape: path(rings)}));
const cityShapeById = new Map(cityShapes.filter(shape => shape.id).map(shape => [shape.id, shape.shape]));
const provinceShapes = layers.province.map(([name, center, rings]) => ({name, center, shape: path(rings)}));
const country = path(layers.country);
const sea = path(layers.sea, false);
const tooltip = $("tooltip");
let changes = new Map();
let drawFrame;

function getCanvas(canvas) {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = Math.round(w * dpr);
  const height = Math.round(h * dpr);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return {ctx, w, h, dpr};
}

function point(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  return [event.clientX - rect.left, event.clientY - rect.top];
}

function niceLabel(ctx, label, x, y, size = 12) {
  ctx.font = "600 " + size + 'px "Microsoft YaHei UI",sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#091a29";
  ctx.strokeText(label, x, y);
  ctx.fillStyle = "#e0f5fa";
  ctx.fillText(label, x, y);
}

function drawReferenceLabels(ctx, width, height, project) {
  const offsets = [[-16, 14], [24, 2], [23, -15]];
  ctx.save();
  baseLabels.forEach(({name, position}, index) => {
    const [x, y] = project(...position);
    if (x < 5 || x > width - 5 || y < 5 || y > height - 5) return;
    const [dx, dy] = offsets[index];
    const labelX = Math.max(23, Math.min(width - 23, x + dx));
    const labelY = Math.max(10, Math.min(height - 11, y + dy));
    gridLine(ctx, x, y, labelX, labelY, "#b3c6ce", .7);
    dot(ctx, x, y, 1.65, "#c6d7dd", "#163346");
    niceLabel(ctx, name, labelX, labelY, 10);
    if (name === "台北" && x > 35 && x < width - 36 && y < height - 29) {
      niceLabel(ctx, "台湾省", x + 15, y + 26, 10);
    }
  });
  ctx.restore();
}

function updateReferenceScale(canvas, scale) {
  const output = canvas.parentElement.querySelector(".map-scale");
  const km = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10].find(value => value * 2 * scale <= 96) || 10;
  output.style.setProperty("--scale-width", Math.round(km * 2 * scale) + "px");
  output.textContent = km + " km · 投影参考";
}

function mapTransform(w, h, view) {
  const scale = Math.min((w - (w < 440 ? 52 : 22)) / mapSpan[0], (h - 22) / mapSpan[1]) * view.zoom;
  return {
    scale, tx: w / 2 + (view.x - mapHome[0] * scale),
    ty: h / 2 + (view.y + mapHome[1] * scale)
  };
}

function drawInset(ctx, w, h) {
  const width = w < 440 ? 60 : 76;
  const height = w < 440 ? 77 : 92;
  const left = w - width - 8;
  const top = h - height - 8;
  const scale = (height - 14) / 4440;
  ctx.save();
  ctx.fillStyle = "#0a2434";
  ctx.fillRect(left, top, width, height);
  ctx.beginPath();
  ctx.rect(left + 1, top + 1, width - 2, height - 2);
  ctx.clip();
  ctx.translate(left + width / 2 - 2350 * scale, top + 1 + 5060 * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#214356";
  ctx.fill(country, "evenodd");
  ctx.strokeStyle = "#6eafbc";
  ctx.lineWidth = .65 / scale;
  ctx.stroke(country);
  ctx.stroke(sea);
  ctx.restore();
  ctx.strokeStyle = "#417287";
  ctx.lineWidth = 1;
  ctx.strokeRect(left + .5, top + .5, width - 1, height - 1);
  ctx.fillStyle = "#0a2434";
  ctx.fillRect(left + 2, top + height - 15, width - 4, 13);
  ctx.font = '10px "Microsoft YaHei UI",sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "#afd4e1";
  ctx.fillText("南海诸岛", left + width / 2, top + height - 2);
  return {left, top, width, height};
}

function drawMap(canvas, metric, view) {
  const {ctx, w, h} = getCanvas(canvas);
  if (w < 40 || h < 40) return;
  const transform = mapTransform(w, h, view);
  const {scale, tx, ty} = transform;
  canvas.mapTransform = transform;
  updateReferenceScale(canvas, scale);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  ctx.fillStyle = empty;
  ctx.fill(country, "evenodd");
  for (const {id, shape} of cityShapes) {
    const city = byId.get(id);
    let color = empty;
    if (city && inRegion(city)) {
      if (metric === 2) {
        const group = changes.get(id).group;
        color = state.category === "all" || state.category === group ? categoryInfo[group][1] : dimmed;
      } else {
        color = metricColor(value(city, metric), metric);
      }
    }
    ctx.fillStyle = color;
    ctx.fill(shape, "evenodd");
    ctx.lineWidth = .55 / scale;
    ctx.strokeStyle = "#122e41";
    ctx.stroke(shape);
  }
  ctx.lineWidth = .69 / scale;
  ctx.strokeStyle = "#5a8598";
  for (const feature of provinceShapes) ctx.stroke(feature.shape);
  ctx.lineWidth = .8 / scale;
  ctx.strokeStyle = "#72afbf";
  ctx.stroke(country);
  ctx.stroke(sea);
  for (const [id, color, width] of [[state.hover, "#fff", 1.8], [state.selected, "#92f6ff", 1.9]]) {
    const shape = cityShapeById.get(id);
    if (shape) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width / scale;
      ctx.stroke(shape);
    }
  }
  ctx.restore();
  const shown = new Set(["新疆", "西藏", "内蒙古", "青海", "四川", "云南", "黑龙江", "甘肃", "广东", "河南"]);
  if (view.zoom < 2.2) {
    for (const {name, center} of provinceShapes) {
      const short = name.replace(/维吾尔自治区|壮族自治区|回族自治区|自治区|省$/g, "");
      if (!shown.has(short)) continue;
      if (state.region !== "all" && !cities.some(city => city.province.startsWith(short) && inRegion(city))) continue;
      const x = tx + center[0] * scale;
      const y = ty - center[1] * scale;
      if (x > 21 && x < w - 20 && y > 12 && y < h - 10) niceLabel(ctx, short, x, y, 11);
    }
  }
  const selected = byId.get(state.selected);
  if (selected && inRegion(selected)) {
    const x = tx + selected.center[0] * scale;
    const y = ty - selected.center[1] * scale;
    if (x > 6 && x < w - 6 && y > 7 && y < h - 7) {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.strokeStyle = "#173b31";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      niceLabel(ctx, selected.name.replace(/市$/, ""), Math.max(25, Math.min(w - 25, x)), Math.max(10, y - 12));
    }
  }
  drawReferenceLabels(ctx, w, h, (x, y) => [tx + x * scale, ty - y * scale]);
  canvas.inset = drawInset(ctx, w, h);
}

function hitCity(event, canvas) {
  if (!canvas.mapTransform) return null;
  const [x, y] = point(event, canvas);
  const inset = canvas.inset;
  if (x >= inset.left && y >= inset.top) return null;
  const {scale, tx, ty} = canvas.mapTransform;
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.resetTransform();
  const found = cityShapes.find(feature => feature.id && inRegion(byId.get(feature.id))
    && ctx.isPointInPath(feature.shape, (x - tx) / scale, (y - ty) / scale, "evenodd"));
  ctx.restore();
  return found ? byId.get(found.id) : null;
}

function showTooltip(event, content) {
  tooltip.textContent = content;
  tooltip.hidden = false;
  const left = Math.min(event.clientX + 12, window.innerWidth - tooltip.offsetWidth - 7);
  const top = Math.min(event.clientY + 12, window.innerHeight - tooltip.offsetHeight - 7);
  tooltip.style.left = Math.max(3, left) + "px";
  tooltip.style.top = Math.max(3, top) + "px";
}

function hideTooltip() {
  tooltip.hidden = true;
}

function queueDraw() {
  if (!drawFrame) drawFrame = requestAnimationFrame(draw);
}

function setHover(city) {
  const id = city?.id || null;
  if (id !== state.hover) {
    state.hover = id;
    queueDraw();
  }
}

function cityTooltip(city, metric) {
  if (metric === 2) {
    const delta = changes.get(city.id);
    return city.name + " · " + state.start + "—" + state.end + "\nΔDILS3 " + signed(delta.x) + "   ΔITFP " + signed(delta.y);
  }
  return city.name + " · " + state.year + "\nDILS3 " + format(value(city, 0)) + "   ITFP " + format(value(city, 1));
}

function zoomMap(view, factor) {
  const next = Math.max(1, Math.min(8, view.zoom * factor));
  const ratio = next / view.zoom;
  view.zoom = next;
  view.x *= ratio;
  view.y *= ratio;
  if (next === 1) Object.assign(view, {x: 0, y: 0});
  queueDraw();
}

function bindMap(id, metric, view) {
  const canvas = $(id);
  let drag;
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || event.isPrimary === false) return;
    drag = {x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (drag) {
      const x = event.clientX - drag.x;
      const y = event.clientY - drag.y;
      if (Math.hypot(x, y) > 4) drag.moved = true;
      if (drag.moved) {
        view.x = drag.vx + x;
        view.y = drag.vy + y;
        hideTooltip();
        queueDraw();
        return;
      }
    }
    const city = hitCity(event, canvas);
    setHover(city);
    if (city) showTooltip(event, cityTooltip(city, metric));
    else hideTooltip();
  });
  canvas.addEventListener("pointerleave", () => { setHover(null); hideTooltip(); });
  canvas.addEventListener("pointerup", event => {
    if (drag && !drag.moved) {
      const city = hitCity(event, canvas);
      if (city) chooseCity(city);
    }
    drag = null;
  });
  canvas.addEventListener("pointercancel", () => { drag = null; setHover(null); hideTooltip(); });
  canvas.addEventListener("dblclick", () => zoomMap(view, 1.4));
  canvas.addEventListener("wheel", event => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    zoomMap(view, event.deltaY < 0 ? 1.22 : 1 / 1.22);
  }, {passive: false});
  canvas.parentElement.querySelectorAll("[data-zoom]").forEach(button => {
    button.addEventListener("click", () => {
      if (button.dataset.zoom === "reset") {
        Object.assign(view, {zoom: 1, x: 0, y: 0});
        queueDraw();
      } else zoomMap(view, button.dataset.zoom === "in" ? 1.4 : 1 / 1.4);
    });
  });
}
bindMap("land-map", 0, state.view);
bindMap("tfp-map", 1, state.view);
bindMap("change-map", 2, state.changeView);


function gridLine(ctx, x1, y1, x2, y2, color = "#305068", width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dot(ctx, x, y, r, fill, outline) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) {
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = outline;
    ctx.stroke();
  }
}

function tickLabel(ctx, label, x, y, align = "center") {
  ctx.font = '12px "Microsoft YaHei UI",sans-serif';
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#bed9ec";
  ctx.fillText(label, x, y);
}

function drawScatter() {
  const canvas = $("scatter");
  const {ctx, w, h} = getCanvas(canvas);
  if (w < 100) return;
  const left = 46, right = w - 17, top = 22, bottom = h - 55;
  const plotW = right - left, plotH = bottom - top;
  const xMax = Math.max(.25, Math.ceil(Math.max(...[...changes.values()].map(d => Math.abs(d.x))) * 2) / 2);
  const yMax = Math.max(.25, Math.ceil(Math.max(...[...changes.values()].map(d => Math.abs(d.y))) * 4) / 4);
  const xAt = value => left + (value + xMax) / (2 * xMax) * plotW;
  const yAt = value => bottom - (value + yMax) / (2 * yMax) * plotH;
  const originX = xAt(0), originY = yAt(0);
  const backgrounds = [["downUp", left, top], ["upUp", originX, top],
    ["downDown", left, originY], ["upDown", originX, originY]];
  for (const [key, x, y] of backgrounds) {
    ctx.fillStyle = categoryInfo[key][1] + (state.category === key ? "1f" : "0a");
    ctx.fillRect(x, y, plotW / 2, plotH / 2);
  }
  for (let i = -2; i <= 2; i++) {
    const x = xAt(xMax * i / 2);
    const y = yAt(yMax * i / 2);
    gridLine(ctx, x, top, x, bottom, i === 0 ? "#8aa49a" : undefined);
    gridLine(ctx, left, y, right, y, i === 0 ? "#8aa49a" : undefined);
    tickLabel(ctx, (xMax * i / 2).toLocaleString("en"), x, bottom + 15);
    tickLabel(ctx, (yMax * i / 2).toLocaleString("en"), left - 6, y, "right");
  }
  tickLabel(ctx, "Δ ITFP", left, 10, "left");
  tickLabel(ctx, "Δ DILS3", (left + right) / 2, h - 15);
  canvas.plot = {left, right, top, bottom, originX, originY};
  canvas.points = [];
  const foreground = [];
  for (const city of cities) {
    if (!inRegion(city)) continue;
    const delta = changes.get(city.id);
    const x = xAt(delta.x), y = yAt(delta.y);
    const isActive = state.category === "all" || delta.group === state.category;
    const highlighted = city.id === state.selected || city.id === state.hover;
    const hue = categoryInfo[delta.group][1];
    dot(ctx, x, y, 3.4, isActive ? hue + "ed" : "#57718170");
    if (isActive || highlighted) canvas.points.push({city, x, y});
    if (highlighted) foreground.push({city, x, y, hue});
  }
  for (const {city, x, y, hue} of foreground) {
    dot(ctx, x, y, 6, hue, "#173b31");
    niceLabel(ctx, city.name.replace(/市$/, ""), Math.max(left + 15, Math.min(right - 15, x)), Math.max(top, y - 13));
  }
}

function scatterHit(event) {
  const canvas = $("scatter");
  const [x, y] = point(event, canvas);
  let closest = null;
  let distance = 8;
  for (const p of canvas.points || []) {
    const next = Math.hypot(x - p.x, y - p.y);
    if (next < distance) {
      distance = next;
      closest = p.city;
    }
  }
  return closest;
}

$("scatter").addEventListener("pointermove", event => {
  const city = scatterHit(event);
  setHover(city);
  if (city) showTooltip(event, cityTooltip(city, 2));
  else hideTooltip();
});
$("scatter").addEventListener("pointerleave", () => { setHover(null); hideTooltip(); });
$("scatter").addEventListener("click", event => {
  const city = scatterHit(event);
  if (city) {
    chooseCity(city);
    return;
  }
  const canvas = $("scatter");
  const [x, y] = point(event, canvas);
  const plot = canvas.plot;
  if (!plot || x < plot.left || x > plot.right || y < plot.top || y > plot.bottom) return;
  const key = x < plot.originX ? (y < plot.originY ? "downUp" : "downDown")
    : (y < plot.originY ? "upUp" : "upDown");
  setCategory(state.category === key ? "all" : key);
});

function trendCities() {
  return [byId.get(state.selected), byId.get(state.compare)].filter(Boolean);
}

function drawLine(canvas, metric) {
  const {ctx, w, h} = getCanvas(canvas);
  if (w < 100) return;
  const left = 49, right = w - 15, top = 21, bottom = h - 33;
  const rows = trendCities();
  const span = rows.flatMap(city => city.series.map(pair => pair[metric]));
  const step = metric === 0 ? .25 : .2;
  const min = Math.floor(Math.min(...span, 0) / step) * step;
  const max = Math.max(step, Math.ceil(Math.max(...span) / step) * step);
  const xAt = year => left + (year - years[0]) / (years.length - 1) * (right - left);
  const yAt = number => bottom - (number - min) / (max - min) * (bottom - top);
  canvas.lineX = {left, right};
  for (let i = 0; i <= 4; i++) {
    const number = min + (max - min) * i / 4;
    const y = yAt(number);
    gridLine(ctx, left, y, right, y);
    tickLabel(ctx, number.toFixed(2), left - 6, y, "right");
  }
  for (const year of [2007, 2010, 2014, 2018, 2021]) {
    tickLabel(ctx, year, xAt(year), bottom + 15, year === 2021 ? "right" : "center");
  }
  gridLine(ctx, xAt(state.year), top, xAt(state.year), bottom, "#627e72");
  rows.forEach((city, index) => {
    ctx.strokeStyle = lineColors[index];
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    for (let i = 0; i < years.length; i++) {
      const x = xAt(years[i]), y = yAt(city.series[i][metric]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    dot(ctx, xAt(state.year), yAt(value(city, metric)), 4.4, lineColors[index], "#fff");
  });
}

function bindLine(id, metric) {
  const canvas = $(id);
  function yearAt(event) {
    const [x] = point(event, canvas);
    const {left, right} = canvas.lineX;
    return Math.max(years[0], Math.min(years.at(-1), Math.round(years[0] + (x - left) / (right - left) * 14)));
  }
  canvas.addEventListener("pointermove", event => {
    if (!canvas.lineX) return;
    const year = yearAt(event);
    showTooltip(event, [String(year), ...trendCities().map(city => city.name + " " + format(dataAt(city, year)[metric]))].join("\n"));
  });
  canvas.addEventListener("pointerleave", hideTooltip);
  canvas.addEventListener("click", event => { if (canvas.lineX) setYear(yearAt(event)); });
}
bindLine("land-line", 0);
bindLine("tfp-line", 1);

function renderTable() {
  const rows = trendCities();
  const table = document.createElement("table");
  const header = table.createTHead().insertRow();
  for (const label of ["年份", ...rows.flatMap(city => [city.name + " DILS3", city.name + " ITFP"])]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    header.append(th);
  }
  const body = table.createTBody();
  for (const year of years) {
    const row = body.insertRow();
    for (const cell of [year, ...rows.flatMap(city => dataAt(city, year).map(format))]) {
      row.insertCell().textContent = cell;
    }
  }
  $("trend-table").querySelector(".table-scroll").replaceChildren(table);
}

function renderSelection() {
  const city = byId.get(state.selected);
  const panel = $("selection");
  const title = document.createElement("strong");
  title.textContent = city.name;
  const location = document.createElement("span");
  location.textContent = city.province + " · " + state.year + " 年";
  const link = document.createElement("a");
  link.href = "#city";
  link.textContent = "查看城市轨迹";
  const numbers = ["DILS3", "ITFP"].map((label, metric) => {
    const line = document.createElement("span");
    const number = document.createElement("b");
    number.textContent = format(value(city, metric));
    line.append(label + " ", number);
    return line;
  });
  panel.replaceChildren(title, location, ...numbers, link);
}

const categoryNodes = new Map();
for (const key of ["all", ...Object.keys(categoryInfo)]) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chip";
  button.dataset.category = key;
  const [label, color] = categoryInfo[key] || ["全部", null];
  if (color) button.append(item(color, label));
  else button.append(document.createTextNode(label));
  const count = document.createElement("b");
  button.append(count);
  button.addEventListener("click", () => setCategory(state.category === key ? "all" : key));
  $("categories").append(button);
  categoryNodes.set(key, {button, count});
}

function refreshCategories() {
  const counts = new Map([["all", 0], ...Object.keys(categoryInfo).map(key => [key, 0])]);
  for (const city of cities) {
    if (!inRegion(city)) continue;
    const {group} = changes.get(city.id);
    counts.set("all", counts.get("all") + 1);
    counts.set(group, counts.get(group) + 1);
  }
  if (state.category !== "all" && !counts.get(state.category)) state.category = "all";
  for (const [key, {button, count}] of categoryNodes) {
    count.textContent = counts.get(key);
    button.hidden = key === "same" && !counts.get(key);
    button.setAttribute("aria-pressed", String(state.category === key));
  }
  text("coverage", regions[state.region] + " · " + counts.get("all") + " 个样本城市");
  text("scatter-count", counts.get("all") + " 城");
  text("change-count", counts.get(state.category) + " 城");
  text("change-period", state.start + " → " + state.end);
}

function renderMedian() {
  const samples = cities.filter(inRegion);
  for (const [index, id] of ["land-median", "tfp-median"].entries()) {
    const sorted = samples.map(city => value(city, index)).sort((a, b) => a - b);
    const middle = (sorted.length - 1) / 2;
    const median = (sorted[Math.floor(middle)] + sorted[Math.ceil(middle)]) / 2;
    text(id, "样本中位数 " + format(median));
  }
}

function setCategory(key) {
  state.category = key;
  refreshCategories();
  queueDraw();
}

function setPeriod(control, year) {
  state[control] = year;
  if (state.start >= state.end) {
    if (control === "start") {
      state.start = Math.min(year, 2020);
      state.end = state.start + 1;
    } else {
      state.end = Math.max(year, 2008);
      state.start = state.end - 1;
    }
  }
  $("start").value = state.start;
  $("end").value = state.end;
  changes = new Map(cities.map(city => [city.id, changeOf(city)]));
  refreshCategories();
  queueDraw();
}
$("start").addEventListener("change", event => setPeriod("start", Number(event.target.value)));
$("end").addEventListener("change", event => setPeriod("end", Number(event.target.value)));

function refreshCity() {
  $("primary").value = state.selected;
  $("compare").value = state.compare ?? "";
  for (const entry of $("compare").options) entry.disabled = +entry.value === state.selected;
  legend("line-legend", trendCities().map((city, index) => [lineColors[index], city.name]));
  renderSelection();
  renderTable();
  queueDraw();
}

function chooseCity(city, locate = false) {
  state.selected = city.id;
  if (state.compare === city.id) state.compare = null;
  if (locate) {
    if (!inRegion(city)) {
      state.region = "all";
      $("region").value = "all";
      refreshCategories();
      renderMedian();
    }
    const canvas = $("land-map");
    const scale = mapTransform(canvas.clientWidth, canvas.clientHeight, {zoom: 2, x: 0, y: 0}).scale;
    Object.assign(state.view, {
      zoom: 2, x: (mapHome[0] - city.center[0]) * scale, y: (city.center[1] - mapHome[1]) * scale
    });
  }
  refreshCity();
}

$("primary").addEventListener("change", event => chooseCity(byId.get(+event.target.value), true));
$("compare").addEventListener("change", event => {
  state.compare = +event.target.value || null;
  refreshCity();
});
$("region").addEventListener("change", event => {
  state.region = event.target.value;
  setHover(null);
  Object.assign(state.view, {zoom: 1, x: 0, y: 0});
  Object.assign(state.changeView, {zoom: 1, x: 0, y: 0});
  if (!inRegion(byId.get(state.selected))) chooseCity(orderedCities.find(inRegion));
  refreshCategories();
  renderMedian();
  queueDraw();
});

function searchCity() {
  const input = $("search");
  const query = input.value.trim().replace(/市$/, "");
  const city = query && (byName.get(query + "市") || byName.get(query)
    || orderedCities.find(result => result.name.includes(query)));
  $("search-note").hidden = Boolean(city);
  if (!city) {
    text("search-note", query ? "未找到匹配的样本城市。" : "请输入城市名称。");
    return;
  }
  input.value = city.name;
  chooseCity(city, true);
}

$("find").addEventListener("click", searchCity);
$("search").addEventListener("keydown", event => {
  if (event.key === "Enter") searchCity();
});
$("search").addEventListener("change", () => {
  if (byName.has($("search").value.trim())) searchCity();
});

let timer = null;
function setYear(year) {
  state.year = year;
  $("year").value = year;
  text("year-out", year);
  document.querySelectorAll(".year-label").forEach(label => { label.textContent = year; });
  renderMedian();
  renderSelection();
  queueDraw();
}

function stopPlaying() {
  clearInterval(timer);
  timer = null;
  $("play").setAttribute("aria-label", "播放年份");
  $("play").firstElementChild.textContent = "▶";
}

$("year").addEventListener("input", event => {
  stopPlaying();
  setYear(Number(event.target.value));
});
$("play").addEventListener("click", () => {
  if (timer) {
    stopPlaying();
    return;
  }
  if (state.year === 2021) setYear(2007);
  $("play").setAttribute("aria-label", "暂停年份播放");
  $("play").firstElementChild.textContent = "Ⅱ";
  timer = setInterval(() => {
    setYear(state.year + 1);
    if (state.year === 2021) stopPlaying();
  }, 730);
});

function draw() {
  drawFrame = null;
  drawMap($("land-map"), 0, state.view);
  drawMap($("tfp-map"), 1, state.view);
  drawMap($("change-map"), 2, state.changeView);
  drawScatter();
  drawLine($("land-line"), 0);
  drawLine($("tfp-line"), 1);
  window.atlasScene?.update();
  window.atlasConnections?.update();
}

setPeriod("start", state.start);
setYear(state.year);
refreshCity();
const resize = new ResizeObserver(queueDraw);
document.querySelectorAll(".canvas-wrap").forEach(element => resize.observe(element));
