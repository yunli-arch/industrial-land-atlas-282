"use strict";

(() => {
  const scene = $("story-map");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cameraStart = {yaw: -.22, tilt: .86, zoom: 1, x: 0, y: 0};
  const spaceCamera = {yaw: -.68, tilt: .63, zoom: .94, x: 0, y: -.12};
  const camera = {...cameraStart};
  const target = {...camera};
  const zByCity = new Map();
  const medianCache = new Map();
  const stageLayers = {boundary: true, grid: true, history: true, trails: true, parallel: false};
  const categoryColors = {downUp: "#7ec7b7", upUp: "#88acd2", downDown: "#ac98c8", upDown: "#e5a476", same: "#adbbc6"};
  const productivityHues = tfpClasses.map(([color]) => color);
  const visual = {
    tfp: {encoding: "每根柱是一座城市，柱越高，工业生产率越高。", note: "生产率色阶", key: [[productivityHues[0],"较低"],[productivityHues[2],"中段"],[productivityHues[4],"较高"]]},
    land: {encoding: "柱越高，供地价差离零越远。用颜色判断正负。", note: "价差符号", key: [["#ffbe6d","正值"],["#c5a0ff","负值"],["#8ba2b1","零值"]]},
    change: {encoding: "柱越高，生产率变化越大。用颜色读两项指标的升降。", note: "变化方向", key: Object.entries(categoryColors).map(([key, color]) => [color, categoryInfo[key][0]])},
    space: {encoding: "横轴是供地价差，竖轴是工业生产率，纵深是年份。", note: "颜色 · 地区", key: spaceRegions.map(([,color,label]) => [color,label])}
  };
  const chapters = [...document.querySelectorAll(".scroll-step")];
  const panel = scene.closest(".story-scene");
  const provinceLabels = new Set(["新疆", "西藏", "内蒙古", "青海", "黑龙江", "四川", "云南", "广东", "山东"]);
  const featureShapes = layers.city.map(([id, rings]) => ({id, rings}));
  const baseX = mapHome[0], baseY = mapHome[1];
  const dataSpace = createDataSpace(baseX, baseY, 1080);
  const degrees = Math.PI / 180;
  let mode = "tfp";
  let chapter = 0;
  let frame = 0;
  let previous = 0;
  let clock = null;
  let cursor = null;
  let hits = [];
  let latest = "";
  let size = {};
  let scrollFrame = 0;
  let following = true;
  let inStory = false;
  let lastStoryProgress = -1;
  let twoCityFocus = false;
  let sliceYear = 2007;

  function freeExplore() {
    if (following) setFollowing(false);
  }

  const grid = [];
  for (let lon = 75; lon <= 135; lon += 10) {
    grid.push(Array.from({length: 37}, (_, i) => projectAlbers(lon, 18 + i)).flat());
  }
  for (let lat = 20; lat <= 50; lat += 10) {
    grid.push(Array.from({length: 33}, (_, i) => projectAlbers(73 + 2 * i, lat)).flat());
  }

  function niceProvince(name) {
    return name.replace(/维吾尔自治区|壮族自治区|回族自治区|自治区|省$/g, "");
  }

  function makeProjection(w, h) {
    const {yaw, tilt, zoom, x, y} = camera;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    const scale = Math.min((w - 30) / 10.9, (h - 30) / 7.45) * zoom;
    const originY = h * (mode === "space" ? .52 : .49);
    const parallel = mode === "space" && stageLayers.parallel;
    return (rawX, rawY, z = 0) => {
      const u = (rawX - baseX) / 1080 - x;
      const v = (rawY - baseY) / 1080 - y;
      const side = u * cy - v * sy;
      const forward = u * sy + v * cy;
      const depth = forward * ct - z * st;
      const perspective = parallel ? 1 : 13 / Math.max(5.5, 13 + depth);
      return [w * .49 + scale * perspective * side, originY - scale * perspective * (forward * st + z * ct), depth];
    };
  }

  function addProjected(ctx, rings, project, z, closed = true) {
    ctx.beginPath();
    for (const ring of rings) {
      let [x, y] = project(ring[0], ring[1], z);
      ctx.moveTo(x, y);
      for (let i = 2; i < ring.length; i += 2) {
        [x, y] = project(ring[i], ring[i + 1], z);
        ctx.lineTo(x, y);
      }
      if (closed) ctx.closePath();
    }
  }

  function drawBoundary(ctx, project) {
    addProjected(ctx, layers.country, project, -.12);
    ctx.fillStyle = "#07121e";
    ctx.fill("evenodd");
    ctx.strokeStyle = "#0c3849";
    ctx.lineWidth = 3;
    ctx.stroke();
    addProjected(ctx, layers.country, project, 0);
    ctx.fillStyle = "#113147";
    ctx.fill("evenodd");

    if (stageLayers.boundary) {
      for (const feature of featureShapes) {
        addProjected(ctx, feature.rings, project, .004);
        const city = byId.get(feature.id);
        const selected = feature.id === state.selected;
        const highlighted = feature.id === state.hover;
        if (city && (selected || highlighted)) {
          ctx.fillStyle = selected ? "#2a7479" : "#22576a";
          ctx.fill("evenodd");
        }
        ctx.strokeStyle = selected ? "#7ed3dc" : "#356176";
        ctx.lineWidth = selected ? 1.25 : .31;
        ctx.stroke();
      }

      ctx.strokeStyle = "#5a9cb0";
      ctx.lineWidth = .57;
      for (const [, , rings] of layers.province) {
        addProjected(ctx, rings, project, .009);
        ctx.stroke();
      }
    }

    addProjected(ctx, layers.country, project, .01);
    ctx.strokeStyle = "#65c1d2";
    ctx.lineWidth = .88;
    ctx.shadowColor = "#42c3df";
    ctx.shadowBlur = 2;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function renderInset(ctx, w, h) {
    const width = w < 460 ? 54 : 68;
    const height = w < 460 ? 66 : 80;
    const left = w - width - 9;
    const top = h - height - (w < 460 ? 13 : 36);
    const scale = (height - 12) / 4440;
    ctx.save();
    ctx.fillStyle = "#081d2bf5";
    ctx.fillRect(left, top, width, height);
    ctx.beginPath();
    ctx.rect(left + 1, top + 1, width - 2, height - 2);
    ctx.clip();
    const projection = (x, y) => [left + width / 2 + (x - 2350) * scale, top + 1 + (5060 - y) * scale];
    addProjected(ctx, layers.country, projection, 0);
    ctx.fillStyle = "#1a4054";
    ctx.fill("evenodd");
    ctx.strokeStyle = "#6da5b6";
    ctx.lineWidth = .65;
    ctx.stroke();
    addProjected(ctx, layers.sea, projection, 0, false);
    ctx.strokeStyle = "#70bfd1";
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "#3e7187";
    ctx.strokeRect(left + .5, top + .5, width - 1, height - 1);
    ctx.fillStyle = "#081d2b";
    ctx.fillRect(left + 2, top + height - 14, width - 4, 12);
    ctx.fillStyle = "#a4d1df";
    ctx.font = '10px "Microsoft YaHei UI",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("南海诸岛", left + width / 2, top + height - 2);
    return {left, top, right: left + width, bottom: top + height};
  }

  function drawLightLabel(ctx, label, x, y, active = false) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = active ? '700 13px "Microsoft YaHei UI",sans-serif' : '500 11px "Microsoft YaHei UI",sans-serif';
    ctx.strokeStyle = "#061724";
    ctx.lineWidth = active ? 3.5 : 2.8;
    ctx.strokeText(label, x, y);
    ctx.fillStyle = active ? "#f2ffff" : "#90bccc";
    ctx.fillText(label, x, y);
  }

  function towerReading(city) {
    if (mode === "land") {
      const n = value(city, 0);
      return [Math.abs(n) * .67, n === 0 ? "#8ba2b1" : n > 0 ? "#ffbe6d" : "#c5a0ff", true];
    }
    if (mode === "change") {
      const d = changes.get(city.id);
      return [Math.abs(d.y) * 1.65, categoryColors[d.group], state.category === "all" || state.category === d.group];
    }
    const n = value(city, 1);
    const color = productivityHues[[.61, .79, .96, 1.15].filter(bound => n >= bound).length];
    return [n * 1.7, color, true];
  }

  function quad(ctx, points, fill, stroke) {
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = .7;
      ctx.stroke();
    }
  }

  function paintTower(ctx, tower, project) {
    const {city, level, hue, active, chosen} = tower;
    const [x, y] = city.center;
    const radius = chosen ? 46 : active ? 29 : 20;
    const corners = [[x-radius,y-radius],[x+radius,y-radius],[x+radius,y+radius],[x-radius,y+radius]];
    const foot = corners.map(([u, v]) => project(u, v, .024));
    const cap = corners.map(([u, v]) => project(u, v, level));
    const walls = foot.map((p, i) => [i, (i + 1) % foot.length, (p[2] + foot[(i + 1) % foot.length][2]) / 2]);
    walls.sort((a, b) => b[2] - a[2]);
    ctx.globalAlpha = active ? (chosen ? 1 : .82) : .34;
    for (const [i, j] of walls) {
      const cast = i % 2 ? "69" : "a5";
      quad(ctx, [foot[i], foot[j], cap[j], cap[i]], hue + cast);
    }
    quad(ctx, cap, hue, chosen ? "#efffff" : null);
    const bottom = project(x, y, .024);
    const top = project(x, y, level);
    if (active) {
      ctx.beginPath();
      ctx.moveTo(bottom[0], bottom[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.strokeStyle = hue + "b5";
      ctx.lineWidth = chosen ? 1.6 : .75;
      ctx.stroke();
    }
    if (chosen) {
      ctx.strokeStyle = "#b4f5ff";
      ctx.lineWidth = 1.15;
      ctx.beginPath();
      ctx.ellipse(bottom[0], bottom[1], 7, 3.2, 0, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.shadowColor = hue;
      ctx.shadowBlur = 10;
    }
    dot(ctx, top[0], top[1], chosen ? 3.6 : active ? 1.65 : .85, hue, chosen ? "#eaffff" : null);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    return {city, bottom, top, active};
  }

  function render(now) {
    frame = 0;
    const elapsed = previous ? Math.min(55, now - previous) : 16;
    previous = now;
    const blend = reduceMotion ? 1 : 1 - Math.exp(-elapsed / 106);
    let moving = false;
    for (const key of Object.keys(camera)) {
      const next = camera[key] + (target[key] - camera[key]) * blend;
      const unsettled = Math.abs(target[key] - next) > .0009;
      camera[key] = unsettled ? next : target[key];
      moving ||= unsettled;
    }

    const {ctx, w, h} = getCanvas(scene);
    if (w < 100 || h < 90) return;
    const project = makeProjection(w, h);
    const bg = ctx.createRadialGradient(w * .52, h * .47, 8, w * .52, h * .49, Math.max(w, h) * .69);
    const spaceMode = mode === "space";
    bg.addColorStop(0, spaceMode ? "#282651" : "#193b53");
    bg.addColorStop(.6, spaceMode ? "#141e39" : "#10263d");
    bg.addColorStop(1, "#061421");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (spaceMode) {
      const nextSlice = sliceYear + (state.year - sliceYear) * blend;
      const sliceMoving = Math.abs(nextSlice - state.year) > .012;
      sliceYear = sliceMoving ? nextSlice : state.year;
      hits = dataSpace.draw({
        ctx, w, h, project, year: state.year, sliceYear, region: state.region,
        selected: state.selected, compare: state.compare, hover: state.hover,
        history: stageLayers.history, trails: stageLayers.trails
      });
      size = {w, h};
      if (moving || sliceMoving) invalidate();
      else previous = 0;
      return;
    }
    if (stageLayers.grid) {
      addProjected(ctx, grid, project, -.02, false);
      ctx.strokeStyle = "#39748b70";
      ctx.lineWidth = .65;
      ctx.stroke();
    }
    drawBoundary(ctx, project);
    if (stageLayers.grid) {
      ctx.save();
      addProjected(ctx, layers.country, project, .011);
      ctx.clip("evenodd");
      addProjected(ctx, grid, project, .012, false);
      ctx.strokeStyle = "#55a0b355";
      ctx.lineWidth = .65;
      ctx.stroke();
      ctx.restore();
    }

    if (stageLayers.boundary) {
      for (const [name, center] of layers.province) {
        const short = niceProvince(name);
        if (!provinceLabels.has(short) || (w < 440 && !["新疆","西藏","四川","黑龙江"].includes(short))) continue;
        const [x, y] = project(center[0], center[1], .04);
        if (x > 34 && x < w - 40 && y > 57 && y < h - 24) drawLightLabel(ctx, short, x, y);
      }
    }

    const towers = [];
    for (const city of cities) {
      if (!inRegion(city)) continue;
      if (twoCityFocus && city.id !== state.selected && city.id !== state.compare) continue;
      const [desired, hue, active] = towerReading(city);
      const level = Math.max(.028, active ? desired : .035);
      const last = zByCity.get(city.id) ?? .028;
      const shown = last + (level - last) * blend;
      const done = Math.abs(level - shown) < .004;
      zByCity.set(city.id, done ? level : shown);
      if (!done) moving = true;
      const chosen = city.id === state.selected || city.id === state.hover;
      const depth = project(city.center[0], city.center[1], .025)[2];
      towers.push({city, level: zByCity.get(city.id), hue, active, chosen, depth});
    }
    towers.sort((a, b) => b.depth - a.depth);
    hits = towers.map(tower => paintTower(ctx, tower, project));
    for (const hit of hits.filter(h => h.city.id === state.selected || h.city.id === state.hover
      || (twoCityFocus && h.city.id === state.compare))) {
      const [x, y] = hit.top;
      if (x >= 20 && x < w - 19 && y >= 0 && y < h - 12) {
        drawLightLabel(ctx, hit.city.name.replace(/市$/, ""), x, Math.max(13, y - 11), true);
      }
    }
    drawReferenceLabels(ctx, w, h, (x, y) => project(x, y, .032));
    const inset = renderInset(ctx, w, h);
    size = {w, h, inset, project};
    $("scene-needle").style.transform = "rotate(" + (-camera.yaw / degrees).toFixed(1) + "deg)";
    if (moving) invalidate();
    else previous = 0;
  }

  function invalidate() {
    if (!frame) frame = requestAnimationFrame(render);
  }


  function storyMedians() {
    if (!medianCache.has(state.region)) {
      const sample = cities.filter(inRegion);
      const mid = (sample.length - 1) / 2;
      const result = [0, 1].map(metric => years.map(year => {
        const series = sample.map(city => dataAt(city, year)[metric]).sort((a, b) => a - b);
        return (series[Math.floor(mid)] + series[Math.ceil(mid)]) / 2;
      }));
      medianCache.set(state.region, result);
    }
    return medianCache.get(state.region);
  }

  function drawMedianTrends() {
    const yearIndex = state.year - years[0];
    storyMedians().forEach((series, metric) => {
      const canvas = $(metric === 0 ? "story-land-trend" : "story-tfp-trend");
      const {ctx, w, h} = getCanvas(canvas);
      if (w < 18 || h < 12) return;
      const hue = metric === 0 ? "#ffbe76" : "#90edfb";
      const low = Math.min(...series);
      const range = Math.max(.01, Math.max(...series) - low);
      const x = i => 4 + i / (series.length - 1) * (w - 8);
      const y = value => h - 5 - (value - low) / range * (h - 10);
      gridLine(ctx, x(yearIndex), 3, x(yearIndex), h - 2, "#6697a9", .8);
      ctx.strokeStyle = hue;
      ctx.lineWidth = 1.45;
      ctx.beginPath();
      series.forEach((n, i) => i ? ctx.lineTo(x(i), y(n)) : ctx.moveTo(x(0), y(n)));
      ctx.stroke();
      dot(ctx, x(yearIndex), y(series[yearIndex]), 2.65, hue, "#102c3d");
    });
  }

  function refreshStory() {
    const count = cities.filter(inRegion).length;
    const spaceMode = mode === "space";
    text("scene-heading", spaceMode ? "三维数据空间" : "城市三维地图");
    scene.setAttribute("aria-label", (spaceMode ? "三维散点图。坐标为供地价差、年份和工业生产率。" : "三维地理地图。")
      + "拖动或按方向键旋转，使用加减键或按钮缩放。");
    panel.classList.toggle("data-space", spaceMode);
    $("scene-compass").hidden = spaceMode;
    $("scene-map-source").hidden = spaceMode;
    $("space-readout").hidden = !spaceMode;
    $("space-search").hidden = !spaceMode;
    for (const button of document.querySelectorAll("[data-layer]")) {
      button.hidden = (button.dataset.layer !== "boundary" && button.dataset.layer !== "grid") !== spaceMode;
    }
    text("scene-encoding", visual[mode].encoding);
    text("scene-year", mode === "change" ? state.start + "–" + state.end : state.year);
    const coverage = mode === "change" && state.category !== "all"
      ? "高亮 " + $("change-count").textContent : count + " 城";
    text("scene-area", twoCityFocus ? "两城对照 · 苏州与深圳" : (spaceMode ? "当年切片" : regions[state.region]) + " · " + coverage);
    const [land, tfp] = storyMedians();
    text("story-land", format(land[state.year - years[0]]));
    text("story-tfp", format(tfp[state.year - years[0]]));
    drawMedianTrends();
    const selected = byId.get(state.selected);
    const name = document.createElement("strong");
    name.textContent = selected.name + " · " + state.year;
    const values = document.createElement("span");
    values.textContent = "DILS3 " + format(value(selected, 0)) + " · ITFP " + format(value(selected, 1));
    $("story-city").replaceChildren(name, values);
    if (spaceMode) {
      const selectedName = document.createElement("strong");
      selectedName.textContent = selected.name;
      const selectedValues = document.createElement("small");
      selectedValues.textContent = values.textContent;
      $("space-readout").replaceChildren(selectedName, selectedValues);
    }
    const caption = document.createElement("span");
    caption.textContent = visual[mode].note;
    $("scene-key").replaceChildren(caption, ...visual[mode].key.map(([color, label]) => item(color, label)));
    $("scene-slider").value = state.year;
    $("scene-slider").disabled = mode === "change";
    $("scene-play").disabled = mode === "change";
    for (const button of document.querySelectorAll("[data-mode]")) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    for (const button of document.querySelectorAll("[data-chapter]")) {
      if (+button.dataset.chapter === chapter) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    chapters.forEach((step, index) => step.toggleAttribute("data-active", index === chapter));
  }

  function updateFromApp() {
    const key = [state.year, state.region, state.start, state.end, state.category, state.selected, mode, chapter, twoCityFocus].join(":");
    if (key !== latest) {
      latest = key;
      refreshStory();
    }
    invalidate();
  }

  function selectMode(next, clearFilter = false) {
    if ((mode === "space") !== (next === "space")) {
      Object.assign(target, next === "space" ? spaceCamera : cameraStart);
      sliceYear = state.year;
      setFlat(false);
      setHover(null);
      hideTooltip();
    }
    mode = next;
    if (mode === "change") {
      stopScene();
      if (clearFilter) setCategory("all");
    }
    updateFromApp();
  }

  function stopScene() {
    clearInterval(clock);
    clock = null;
    text("scene-play", "▶");
    $("scene-play").setAttribute("aria-label", "播放三维时间轴");
  }

  function playScene() {
    stopPlaying();
    stopScene();
    if (state.year >= 2021) setYear(2007);
    text("scene-play", "Ⅱ");
    $("scene-play").setAttribute("aria-label", "暂停三维时间轴");
    clock = setInterval(() => {
      setYear(Math.min(state.year + 1, 2021));
      if (state.year === 2021) stopScene();
    }, 680);
  }

  function cameraHome() {
    Object.assign(target, mode === "space" ? spaceCamera : cameraStart);
    setFlat(false);
    twoCityFocus = false;
    updateFromApp();
  }

  function setFlat(flat) {
    document.querySelector('[data-camera="flat"]').setAttribute("aria-pressed", String(flat));
  }

  function focusCity(city) {
    Object.assign(target, {
      yaw: -.28, tilt: .84, zoom: 1.44,
      x: (city.center[0] - baseX) / 1080 * .72,
      y: (city.center[1] - baseY) / 1080 * .72
    });
    setFlat(false);
    invalidate();
  }

  function useNationalSample() {
    if (state.region !== "all") {
      $("region").value = "all";
      $("region").dispatchEvent(new Event("change"));
    }
  }

  function setFollowing(value) {
    following = value;
    $("scene-follow").setAttribute("aria-pressed", String(value));
    text("scene-follow", value ? "跟随滚动" : "恢复跟随");
  }

  function scrollMarker() {
    return matchMedia("(max-width: 680px)").matches
      ? Math.min(innerHeight * .82, panel.offsetHeight + 62)
      : Math.min(innerHeight * .45, 380);
  }

  function rangeProgress(value, first, last) {
    return Math.min(1, Math.max(0, (value - first) / (last - first)));
  }

  function ease(value) {
    return value * value * (3 - 2 * value);
  }

  function chooseTourCity(city, other) {
    if (state.selected !== city.id) chooseCity(city);
    if (state.compare !== other.id) {
      state.compare = other.id;
      refreshCity();
    }
  }

  function storyAt(index, progress) {
    const view = {...cameraStart};
    twoCityFocus = index === 3;
    let year = index === 0 ? 2007 : 2021;
    let nextMode = "tfp";
    let category = "all";
    if (index === 0) {
      nextMode = progress < .54 ? "tfp" : "land";
      view.yaw -= .22 * ease(progress);
      view.tilt += .1 * ease(progress);
    } else if (index === 1) {
      const elapsed = ease(rangeProgress(progress, .04, .94));
      year = 2007 + Math.round(elapsed * 14);
      view.yaw += .36 * elapsed;
      view.tilt += .12 * elapsed;
      if (progress >= .56) {
        nextMode = "space";
        const orbit = ease(rangeProgress(progress, .56, .98));
        Object.assign(view, spaceCamera, {yaw: spaceCamera.yaw + .41 * orbit, tilt: spaceCamera.tilt + .12 * orbit});
      }
    } else if (index === 2) {
      nextMode = "change";
      if (state.start !== 2007 || state.end !== 2021) {
        state.end = 2021;
        setPeriod("start", 2007);
      }
      category = progress < .34 ? "all" : "downUp";
      view.yaw += .32 * ease(progress);
      view.tilt = 1.1 + .29 * ease(progress);
    } else {
      const suzhou = byName.get("苏州市");
      const shenzhen = byName.get("深圳市");
      const travel = ease(rangeProgress(progress, .19, .77));
      chooseTourCity(travel < .5 ? suzhou : shenzhen, travel < .5 ? shenzhen : suzhou);
      const center = suzhou.center.map((position, axis) => position + travel * (shenzhen.center[axis] - position));
      view.x = (center[0] - baseX) / 1080 * .86;
      view.y = (center[1] - baseY) / 1080 * .86;
      view.zoom = 1.52 + .1 * ease(progress);
      view.yaw = -.29 + .23 * travel;
      view.tilt = .9;
    }
    if (state.year !== year) setYear(year);
    if (state.category !== category) setCategory(category);
    if (mode !== nextMode) selectMode(nextMode);
    Object.assign(target, view);
    setFlat(false);
    updateFromApp();
  }

  function readStoryScroll(force = false) {
    scrollFrame = 0;
    const marker = scrollMarker();
    const starts = chapters.map(step => step.getBoundingClientRect().top);
    const end = chapters.at(-1).getBoundingClientRect().bottom;
    if ($("story-track").getBoundingClientRect().bottom < marker - 4) {
      $("story-progress").value = 1;
      inStory = false;
      return;
    }
    const index = Math.max(0, starts.findLastIndex(top => top <= marker));
    const progress = rangeProgress(marker, starts[index], starts[index + 1] ?? end);
    $("story-progress").value = (index + progress) / chapters.length;
    if (index !== chapter || !inStory || force) {
      const changedChapter = index !== chapter;
      chapter = index;
      inStory = true;
      if (changedChapter || force) setFollowing(true);
      if (following) {
        stopPlaying();
        stopScene();
        useNationalSample();
      }
      lastStoryProgress = -1;
    }
    const key = Math.round(progress * 180);
    if (following && key !== lastStoryProgress) {
      lastStoryProgress = key;
      storyAt(index, progress);
    }
  }

  function queueScroll() {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(() => readStoryScroll());
  }

  function selectChapter(index) {
    setFollowing(true);
    const top = window.scrollY + chapters[index].getBoundingClientRect().top - scrollMarker() + 24;
    window.scrollTo({top: Math.max(0, top), behavior: reduceMotion ? "instant" : "smooth"});
    lastStoryProgress = -1;
    queueScroll();
  }

  const distToSegment = (x, y, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const v = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0;
    return Math.hypot(x - a[0] - v * dx, y - a[1] - v * dy);
  };

  function sceneHit(event) {
    const [x, y] = point(event, scene);
    const inset = size.inset;
    if (inset && x >= inset.left && x <= inset.right && y >= inset.top && y <= inset.bottom) return null;
    let closest = null;
    let best = event.pointerType === "touch" ? 14 : 8;
    for (const row of hits) {
      if (!row.active) continue;
      const distance = Math.min(Math.hypot(x - row.top[0], y - row.top[1]) * .64,
        distToSegment(x, y, row.top, row.bottom) + 1.5);
      if (distance <= best) {
        best = distance;
        closest = row.city;
      }
    }
    return closest;
  }

  function sceneTooltip(event, city) {
    showTooltip(event, cityTooltip(city, mode === "change" ? 2 : mode === "land" ? 0 : 1));
  }

  function zoom(factor) {
    target.zoom = Math.max(.7, Math.min(3.7, target.zoom * factor));
    invalidate();
  }

  function rotate(x, y) {
    target.yaw += x;
    target.tilt = Math.max(.29, Math.min(Math.PI / 2, target.tilt + y));
    setFlat(target.tilt > 1.54);
    invalidate();
  }

  scene.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    scene.focus({preventScroll: true});
    cursor = {startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, drag: false, scrolling: false};
    scene.setPointerCapture(event.pointerId);
  });
  scene.addEventListener("pointermove", event => {
    if (cursor) {
      const travelX = event.clientX - cursor.startX;
      const travelY = event.clientY - cursor.startY;
      if (!cursor.drag && event.pointerType === "touch" && Math.abs(travelY) > 4 && Math.abs(travelY) >= Math.abs(travelX)) {
        cursor.scrolling = true;
        return;
      }
      if (cursor.scrolling) return;
      if (Math.hypot(travelX, travelY) > 4) cursor.drag = true;
      if (cursor.drag) {
        freeExplore();
        const dx = event.clientX - cursor.x, dy = event.clientY - cursor.y;
        if (event.shiftKey) {
          target.x -= dx / Math.max(45, size.w / 11) / target.zoom;
          target.y += dy / Math.max(45, size.w / 11) / target.zoom;
          invalidate();
        } else rotate(dx * .007, dy * .006);
        cursor.x = event.clientX;
        cursor.y = event.clientY;
        setHover(null);
        hideTooltip();
        return;
      }
    }
    const city = sceneHit(event);
    setHover(city);
    if (city) sceneTooltip(event, city);
    else hideTooltip();
  });
  scene.addEventListener("pointerup", event => {
    if (cursor && !cursor.drag && !cursor.scrolling) {
      const city = sceneHit(event);
      if (city) {
        freeExplore();
        if (twoCityFocus && state.compare === city.id) chooseTourCity(city, byId.get(state.selected));
        else chooseCity(city);
      }
    }
    cursor = null;
  });
  scene.addEventListener("pointerleave", () => { setHover(null); hideTooltip(); });
  scene.addEventListener("pointercancel", () => { cursor = null; setHover(null); hideTooltip(); });
  scene.addEventListener("dblclick", event => {
    freeExplore();
    const city = sceneHit(event);
    if (city) focusCity(city);
    else zoom(1.22);
  });
  scene.addEventListener("wheel", event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    freeExplore();
    zoom(event.deltaY < 0 ? 1.11 : 1 / 1.11);
  }, {passive: false});
  scene.addEventListener("keydown", event => {
    const controls = {
      ArrowLeft: () => rotate(-.13, 0), ArrowRight: () => rotate(.13, 0),
      ArrowUp: () => rotate(0, .1), ArrowDown: () => rotate(0, -.1),
      "+": () => zoom(1.2), "=": () => zoom(1.2), "-": () => zoom(1 / 1.2),
      Home: cameraHome
    };
    const action = controls[event.key];
    if (action) {
      event.preventDefault();
      freeExplore();
      action();
    }
  });
  for (const button of document.querySelectorAll("[data-camera]")) {
    button.addEventListener("click", () => {
      freeExplore();
      const name = button.dataset.camera;
      if (name === "in" || name === "out") zoom(name === "in" ? 1.25 : 1 / 1.25);
      else if (name === "reset") cameraHome();
      else {
        const flat = button.getAttribute("aria-pressed") !== "true";
        target.tilt = flat ? Math.PI / 2 : (mode === "space" ? spaceCamera.tilt : cameraStart.tilt);
        setFlat(flat);
        invalidate();
      }
    });
  }
  for (const button of document.querySelectorAll("[data-layer]")) {
    button.addEventListener("click", () => {
      const key = button.dataset.layer;
      stageLayers[key] = !stageLayers[key];
      button.setAttribute("aria-pressed", String(stageLayers[key]));
      invalidate();
    });
  }
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => {
      freeExplore();
      twoCityFocus = false;
      selectMode(button.dataset.mode, true);
    });
  }
  for (const button of document.querySelectorAll("[data-chapter]")) {
    button.addEventListener("click", () => selectChapter(+button.dataset.chapter));
  }
  for (const button of document.querySelectorAll("[data-focus-city]")) {
    button.addEventListener("click", () => {
      freeExplore();
      const city = byName.get(button.dataset.focusCity);
      const other = byName.get(city.name === "苏州市" ? "深圳市" : "苏州市");
      useNationalSample();
      chooseTourCity(city, other);
      twoCityFocus = true;
      selectMode("tfp");
      focusCity(city);
    });
  }
  $("scene-follow").addEventListener("click", () => {
    if (following) freeExplore();
    else readStoryScroll(true);
  });
  $("space-search").addEventListener("submit", event => {
    event.preventDefault();
    const input = $("space-city");
    const query = input.value.trim().replace(/市$/, "");
    const city = query && (byName.get(query + "市") || byName.get(query)
      || orderedCities.find(result => result.name.includes(query)));
    if (!city) {
      input.setCustomValidity("请选择 282 个样本城市中的一座。");
      input.reportValidity();
      return;
    }
    freeExplore();
    if (!inRegion(city)) useNationalSample();
    input.value = city.name;
    chooseCity(city);
  });
  $("space-city").addEventListener("input", event => event.target.setCustomValidity(""));
  $("scene-slider").addEventListener("input", event => {
    freeExplore();
    stopScene();
    stopPlaying();
    setYear(+event.target.value);
  });
  $("scene-play").addEventListener("click", () => {
    freeExplore();
    if (clock) stopScene();
    else playScene();
  });
  $("year").addEventListener("input", stopScene);
  $("play").addEventListener("click", stopScene);
  $("find").addEventListener("click", () => {
    if ($("search-note").hidden) {
      twoCityFocus = false;
      if (mode === "space") selectMode("tfp");
      focusCity(byId.get(state.selected));
    }
  });
  $("search").addEventListener("keydown", event => {
    if (event.key === "Enter" && $("search-note").hidden) {
      twoCityFocus = false;
      if (mode === "space") selectMode("tfp");
      focusCity(byId.get(state.selected));
    }
  });
  const sceneResize = new ResizeObserver(() => {
    $("story-track").style.setProperty("--story-map-height", panel.offsetHeight + "px");
    drawMedianTrends();
    invalidate();
    queueScroll();
  });
  sceneResize.observe(scene);
  sceneResize.observe(panel);
  sceneResize.observe($("story-land-trend"));
  window.atlasScene = {update: updateFromApp};
  setYear(2007);
  updateFromApp();
  window.addEventListener("scroll", queueScroll, {passive: true});
  window.addEventListener("resize", queueScroll);
  for (const link of document.querySelectorAll('.story-track a[href^="#"], .topbar nav a[href^="#"]:not([href="#story"])')) {
    link.addEventListener("click", event => {
      const destination = document.querySelector(link.getAttribute("href"));
      if (!destination || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      destination.scrollIntoView({behavior: "instant"});
      history.replaceState(null, "", link.getAttribute("href"));
    });
  }
  queueScroll();
})();
