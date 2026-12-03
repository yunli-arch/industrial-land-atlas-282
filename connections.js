"use strict";

(() => {
  const canvas = $("connections-canvas");
  const anchorSelect = $("connections-anchor");
  const levelSelect = $("connections-level");
  const yearInput = $("connections-year");
  const playback = $("connections-play");
  const palette = new Map(spaceRegions.map(([key, hue]) => [key, hue]));
  const normalize = name => name.replace(/(?:维吾尔自治区|壮族自治区|回族自治区|自治区|特别行政区|回族|省|市)$/, "");
  const groups = new Map();

  for (const city of orderedCities) {
    const province = normalize(city.province);
    if (!groups.has(province)) groups.set(province, []);
    groups.get(province).push(city);
  }
  const provinces = provinceShapes
    .filter(shape => groups.has(normalize(shape.name)))
    .map(shape => {
      const key = normalize(shape.name);
      const sample = groups.get(key);
      return {key, name: shape.name, center: shape.center, region: sample[0].region, shape: shape.shape, sample};
    }).sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));

  const cityNodes = orderedCities.map(city => ({
    key: String(city.id), name: city.name, center: city.center, region: city.region, city
  }));
  const metrics = [[0, "DILS3"], [1, "ITFP"]];
  const observations = cities.flatMap(city => city.series);
  const deviations = metrics.map(([axis]) => {
    const mean = observations.reduce((sum, pair) => sum + pair[axis], 0) / observations.length;
    return Math.sqrt(observations.reduce((sum, pair) => sum + (pair[axis] - mean) ** 2, 0) / observations.length);
  });
  const view = {zoom: 1, x: 0, y: 0};

  let level = "province";
  let anchor = provinces.find(province => province.key === "江苏") || provinces[0];
  let sameProvince = false;
  let inspectedKey = "";
  let hoverKey = "";
  let displayed = [];
  let hitNodes = [];
  let hitLinks = [];
  let screenToMap = null;
  let frame = 0;
  let previousYear = null;
  let lastInset = null;

  function median(values) {
    const sorted = values.sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function reading(node) {
    if (node.city) return dataAt(node.city, state.year);
    return metrics.map(([axis]) => median(node.sample.map(city => dataAt(city, state.year)[axis])));
  }

  function separation(a, b, mode) {
    const difference = metrics.map(([axis]) => Math.abs(a[axis] - b[axis]) / deviations[axis]);
    return mode === "both" ? Math.hypot(...difference) : difference[Number(mode)];
  }

  function activeNodes() {
    if (level === "province") return provinces;
    if (!sameProvince) return cityNodes;
    const province = normalize(anchor.city.province);
    return cityNodes.filter(node => normalize(node.city.province) === province);
  }

  function formatPair(values) {
    return metrics.map(([axis, label]) => label + " " + format(values[axis])).join(" · ");
  }

  for (const [key, hue, name] of spaceRegions) {
    $("connections-key").append(item(hue, name));
  }
  const widthKey = document.createElement("span");
  widthKey.textContent = "线越粗，指标越接近";
  $("connections-key").append(widthKey);

  function populateAnchors() {
    const choices = level === "province" ? provinces : cityNodes;
    anchorSelect.replaceChildren(...choices.map(node => option(node.name, node.key)));
    anchorSelect.value = anchor.key;
  }

  function chooseLevel(next) {
    if (next === level) return;
    if (next === "city") {
      const provincialValues = reading(anchor);
      const city = [...anchor.sample].sort((a, b) =>
        separation(dataAt(a, state.year), provincialValues, "both")
        - separation(dataAt(b, state.year), provincialValues, "both"))[0];
      anchor = cityNodes.find(node => node.city === city);
    } else {
      anchor = provinces.find(province => province.key === normalize(anchor.city.province)) || provinces[0];
    }
    level = next;
    levelSelect.value = level;
    $("connection-search-form").hidden = level !== "city";
    sameProvince = next === "city";
    populateAnchors();
    refresh(true);
  }

  function setAnchor(node) {
    if (!node || node.key === anchor.key) return;
    anchor = node;
    anchorSelect.value = node.key;
    refresh(true);
  }

  function showPair() {
    const pair = $("connections-pair");
    const connection = displayed.find(link => link.node.key === inspectedKey);
    const title = document.createElement("strong");
    const source = document.createElement("span");
    source.textContent = anchor.name + " · " + formatPair(reading(anchor));
    if (!connection) {
      title.textContent = "当前范围只含基准城市";
      pair.replaceChildren(title, source);
    } else {
      title.textContent = "标准化距离 " + format(connection.distance);
      const target = document.createElement("span");
      target.textContent = connection.node.name + " · " + formatPair(connection.values);
      pair.replaceChildren(title, source, target);
    }
    $("connections-compare").hidden = !(level === "city" && connection);
    for (const button of $("connections-ranks").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.key === inspectedKey));
    }
  }

  function inspect(key) {
    inspectedKey = key;
    showPair();
    requestDraw();
  }

  function refresh(reset = false) {
    previousYear = state.year;
    yearInput.value = state.year;
    text("connections-year-value", state.year);
    const metric = $("connections-metric").value;
    const source = reading(anchor);
    const nodes = activeNodes();
    const max = $("connections-limit").value;
    const ranked = nodes.filter(node => node.key !== anchor.key).map(node => {
      const values = reading(node);
      return {node, values, distance: separation(source, values, metric)};
    }).sort((a, b) => a.distance - b.distance || a.node.name.localeCompare(b.node.name, "zh-CN"));
    displayed = max === "all" ? ranked : ranked.slice(0, Number(max));
    if (reset || !displayed.some(link => link.node.key === inspectedKey)) inspectedKey = displayed[0]?.node.key ?? "";
    hoverKey = "";
    text("connections-focus", anchor.name);
    text("connections-drill", level === "province" ? "查看省内城市" : sameProvince ? "扩展到全国" : "仅看同省");
    text("connections-coverage", nodes.length + (level === "province" ? " 个省级样本区域" : " 个样本城市")
      + " · " + displayed.length + " 条连线" + (level === "province" ? " · 城市中位数" : ""));
    const rows = displayed.map((link, index) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.key = link.node.key;
      const name = document.createElement("span");
      name.textContent = (index + 1) + ". " + link.node.name;
      const distance = document.createElement("strong");
      distance.textContent = format(link.distance);
      button.append(name, distance);
      button.addEventListener("click", () => inspect(link.node.key));
      li.append(button);
      return li;
    });
    $("connections-ranks").replaceChildren(...rows);
    showPair();
    requestDraw();
  }

  function route(from, to) {
    const differenceX = to[0] - from[0], differenceY = to[1] - from[1];
    const length = Math.hypot(differenceX, differenceY);
    const bend = Math.min(105, length * .27);
    return {from, to, control: [(from[0] + to[0]) / 2,
      (from[1] + to[1]) / 2 - bend]};
  }

  function draw() {
    frame = 0;
    const {ctx, w, h} = getCanvas(canvas);
    if (!w || !h) return;
    const {scale, tx, ty} = mapTransform(w, h, view);
    screenToMap = {scale, tx, ty};
    const project = ([x, y]) => [tx + x * scale, ty - y * scale];
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#142b3c");
    bg.addColorStop(1, "#0c1e2e");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#20384a";
    ctx.fill(country, "evenodd");
    ctx.lineWidth = .65 / scale;
    ctx.strokeStyle = "#688297";
    ctx.stroke(country);
    ctx.stroke(sea);
    for (const province of provinceShapes) {
      const matched = provinces.find(node => node.shape === province.shape);
      if (matched && (matched.key === anchor.key && level === "province")) {
        ctx.fillStyle = palette.get(matched.region) + "42";
        ctx.fill(province.shape, "evenodd");
      }
      ctx.strokeStyle = "#526d82";
      ctx.stroke(province.shape);
    }
    if (level === "city") {
      ctx.strokeStyle = "#435d71";
      ctx.lineWidth = .4 / scale;
      for (const feature of cityShapes) ctx.stroke(feature.shape);
    }
    ctx.restore();

    const from = project(anchor.center);
    const connections = displayed.map(link => ({...link, ...route(from, project(link.node.center))}));
    const focus = hoverKey || inspectedKey;
    const ordered = [...connections].sort((a, b) => Number(a.node.key === focus) - Number(b.node.key === focus));
    for (const connection of ordered) {
      const emphasized = connection.node.key === focus;
      const gradient = ctx.createLinearGradient(...connection.from, ...connection.to);
      gradient.addColorStop(0, palette.get(anchor.region));
      gradient.addColorStop(1, palette.get(connection.node.region));
      ctx.beginPath();
      ctx.moveTo(...connection.from);
      ctx.quadraticCurveTo(...connection.control, ...connection.to);
      ctx.strokeStyle = gradient;
      ctx.globalAlpha = emphasized ? .98 : displayed.length > 30 ? .29 : .66;
      ctx.lineWidth = (.75 + 3.15 / (1 + connection.distance)) * (emphasized ? 1.4 : 1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    hitLinks = connections;
    const linked = new Set(connections.map(connection => connection.node.key));
    hitNodes = activeNodes().map(node => ({node, point: project(node.center)}));
    for (const {node, point: [x, y]} of hitNodes) {
      const isAnchor = node.key === anchor.key, isFocus = node.key === focus;
      const visible = isAnchor || linked.has(node.key);
      dot(ctx, x, y, isAnchor ? 6 : isFocus ? 5 : visible ? 3.2 : 1.8,
        palette.get(node.region) + (visible ? "ff" : "75"), isAnchor || isFocus ? "#f3fbff" : null);
      if ((isAnchor || isFocus) && x > 15 && y > 12 && x < w - 15 && y < h - 12) {
        niceLabel(ctx, node.name.replace(/(省|市)$/, ""), Math.max(23, Math.min(w - 25, x)),
          isAnchor ? y - 13 : y + 14, 12);
      }
    }
    drawReferenceLabels(ctx, w, h, (x, y) => project([x, y]));
    lastInset = drawInset(ctx, w, h);
    updateReferenceScale(canvas, scale);
  }

  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function nodeAt(x, y) {
    let closest = null;
    let limit = level === "city" ? 9 : 12;
    for (const entry of hitNodes) {
      const distance = Math.hypot(x - entry.point[0], y - entry.point[1]);
      if (distance < limit) {
        closest = entry.node;
        limit = distance;
      }
    }
    return closest;
  }

  function linkAt(x, y) {
    let best = 7, selected = null;
    for (const link of hitLinks) {
      for (let step = 1; step < 23; step++) {
        const t = step / 23, u = 1 - t;
        const px = u * u * link.from[0] + 2 * u * t * link.control[0] + t * t * link.to[0];
        const py = u * u * link.from[1] + 2 * u * t * link.control[1] + t * t * link.to[1];
        const distance = Math.hypot(x - px, y - py);
        if (distance < best) {
          best = distance;
          selected = link;
        }
      }
    }
    return selected;
  }

  function provinceAt(x, y) {
    if (level !== "province" || !screenToMap) return null;
    const {scale, tx, ty} = screenToMap;
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.resetTransform();
    const found = provinces.find(province => ctx.isPointInPath(province.shape, (x - tx) / scale, (y - ty) / scale, "evenodd"));
    ctx.restore();
    return found;
  }

  function targetAt(event) {
    const [x, y] = point(event, canvas);
    if (lastInset && x >= lastInset.left && y >= lastInset.top) return {};
    const node = nodeAt(x, y);
    if (node) return {node};
    const link = linkAt(x, y);
    return link ? {link} : {node: provinceAt(x, y)};
  }

  canvas.addEventListener("pointermove", event => {
    const {node, link} = targetAt(event);
    hoverKey = link?.node.key || node?.key || "";
    if (link) showTooltip(event, anchor.name + "  ·  " + link.node.name + "\n标准化距离 " + format(link.distance));
    else if (node) showTooltip(event, node.name + " · " + state.year + "\n" + formatPair(reading(node)));
    else hideTooltip();
    requestDraw();
  });
  canvas.addEventListener("pointerleave", () => {
    hoverKey = "";
    hideTooltip();
    requestDraw();
  });
  canvas.addEventListener("click", event => {
    const {node, link} = targetAt(event);
    if (node) setAnchor(node);
    else if (link) inspect(link.node.key);
  });

  levelSelect.addEventListener("change", () => chooseLevel(levelSelect.value));
  const citySearch = $("connection-search");
  citySearch.addEventListener("input", () => citySearch.setCustomValidity(""));
  $("connection-search-form").addEventListener("submit", event => {
    event.preventDefault();
    const query = citySearch.value.trim().replace(/市$/, "");
    const direct = byName.get(query) || byName.get(query + "市");
    const match = query && (direct || orderedCities.find(city => city.name.includes(query)));
    if (!match) {
      citySearch.setCustomValidity("请输入 282 个样本城市中的城市名。");
      citySearch.reportValidity();
      return;
    }
    citySearch.value = match.name;
    const node = cityNodes.find(candidate => candidate.city.id === match.id);
    setAnchor(node);
  });
  anchorSelect.addEventListener("change", () => setAnchor((level === "province" ? provinces : cityNodes)
    .find(node => node.key === anchorSelect.value)));
  $("connections-metric").addEventListener("change", () => refresh(true));
  $("connections-limit").addEventListener("change", () => refresh());
  $("connections-drill").addEventListener("click", () => {
    if (level === "province") chooseLevel("city");
    else {
      sameProvince = !sameProvince;
      refresh(true);
    }
  });
  $("connections-compare").addEventListener("click", () => {
    const comparison = displayed.find(link => link.node.key === inspectedKey)?.node.city;
    if (level !== "city" || !comparison) return;
    chooseCity(anchor.city);
    state.compare = comparison.id;
    refreshCity();
    $("city").scrollIntoView({behavior: "instant"});
    history.replaceState(null, "", "#city");
  });
  yearInput.addEventListener("input", () => {
    const main = $("year");
    main.value = yearInput.value;
    main.dispatchEvent(new Event("input"));
  });
  playback.addEventListener("click", () => {
    $("play").click();
    sync();
  });
  for (const button of document.querySelectorAll("[data-connection-view]")) {
    button.addEventListener("click", () => {
      const operation = button.dataset.connectionView;
      if (operation === "reset") Object.assign(view, {zoom: 1, x: 0, y: 0});
      else {
        const factor = operation === "in" ? 1.4 : 1 / 1.4;
        view.zoom = Math.max(.75, Math.min(4, view.zoom * factor));
        const [x, y] = anchor.center;
        const {scale} = mapTransform(canvas.clientWidth, canvas.clientHeight, view);
        const fraction = 1 - 1 / view.zoom;
        view.x = -(x - mapHome[0]) * scale * fraction;
        view.y = (y - mapHome[1]) * scale * fraction;
      }
      requestDraw();
    });
  }

  function sync() {
    if (state.year !== previousYear) refresh();
    const active = Boolean(timer);
    playback.textContent = active ? "Ⅱ" : "▶";
    playback.setAttribute("aria-label", active ? "暂停连线年份" : "播放连线年份");
  }
  $("play").addEventListener("click", sync);
  window.atlasConnections = {update: sync};
  new ResizeObserver(requestDraw).observe(canvas);
  populateAnchors();
  refresh(true);
})();
