"use strict";

const spaceRegions = [
  ["1", "#54e7ef", "东部"], ["2", "#ab98ff", "东北"],
  ["3", "#ffc66f", "中部"], ["4", "#ff83ab", "西部"]
];

function createDataSpace(baseX, baseY, unit) {
  const left = -3.82, right = 4.05, back = 2.43, front = -2.70, ceiling = 2.55;
  const landX = value => left + (value + .6) / 4.6 * (right - left);
  const yearY = year => back + (year - 2007) / 14 * (front - back);
  const tfpZ = value => value / 2 * ceiling;
  const coordinates = (year, pair) => [landX(pair[0]), yearY(year), tfpZ(pair[1])];
  const records = cities.map(city => ({
    city, rows: years.map((year, index) => coordinates(year, city.series[index]))
  }));

  function polygon(ctx, corners, fill, stroke) {
    ctx.beginPath();
    corners.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = .8;
      ctx.stroke();
    }
  }

  function line(ctx, a, b, hue, width = .85) {
    gridLine(ctx, a[0], a[1], b[0], b[1], hue, width);
  }

  function label(ctx, value, x, y, color, strong = false) {
    ctx.font = (strong ? "720 12px" : "500 11px") + ' "Microsoft YaHei UI",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3.3;
    ctx.strokeStyle = "#0b172b";
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }

  function draw({ctx, w, h, project, year, sliceYear, region, selected, compare, hover, history, trails}) {
    const compact = w < 420;
    const projectWorld = (x, y, z) => project(baseX + x * unit, baseY + y * unit, z);
    const backLeft = projectWorld(left, back, 0), backRight = projectWorld(right, back, 0);
    const frontLeft = projectWorld(left, front, 0), frontRight = projectWorld(right, front, 0);
    const topLeft = projectWorld(left, back, ceiling), topRight = projectWorld(right, back, ceiling);
    polygon(ctx, [backLeft, backRight, topRight, topLeft], "#26265068", "#616aa067");
    polygon(ctx, [backLeft, backRight, frontRight, frontLeft], "#2129448e", "#6f79ad69");

    const ySlice = yearY(sliceYear);
    polygon(ctx, [
      projectWorld(left, ySlice, 0), projectWorld(right, ySlice, 0),
      projectWorld(right, ySlice, ceiling), projectWorld(left, ySlice, ceiling)
    ], "#56bde417", "#71d6e49c");
    const zero = landX(0);
    ctx.save();
    ctx.setLineDash([4, 4]);
    line(ctx, projectWorld(zero, back, 0), projectWorld(zero, front, 0), "#e8b6ffad");
    line(ctx, projectWorld(zero, back, 0), projectWorld(zero, back, ceiling), "#e8b6ff91");
    ctx.restore();

    for (const n of (compact ? [0, 1, 2, 4] : [-.6, 0, 1, 2, 3, 4])) {
      const x = landX(n);
      const frontPoint = projectWorld(x, front, 0);
      const backPoint = projectWorld(x, back, 0);
      line(ctx, frontPoint, backPoint, "#6c86a75a");
      line(ctx, backPoint, projectWorld(x, back, ceiling), "#7b88ba48");
      if (frontPoint[0] > 14 && frontPoint[0] < w - 16 && frontPoint[1] < h - 13) {
        label(ctx, String(n), frontPoint[0], frontPoint[1] + 11, n === 0 ? "#e9bcfb" : "#b4c8df");
      }
    }
    for (const tick of (compact ? [2007, 2014, 2021] : [2007, 2011, 2016, 2021])) {
      const y = yearY(tick);
      const a = projectWorld(left, y, 0);
      const b = projectWorld(right, y, 0);
      line(ctx, a, b, "#7799b45e");
      const tickX = b[0] + (compact ? -17 : 21);
      if (tickX > 17 && tickX < w - 16 && b[1] < h - (compact ? 29 : 11)) {
        label(ctx, String(tick), tickX, b[1] - 2, "#a4d4f1");
      }
    }
    for (const tick of [.5, 1, 1.5, 2]) {
      const z = tfpZ(tick);
      const a = projectWorld(left, back, z);
      line(ctx, a, projectWorld(right, back, z), "#8291bc55");
      if (a[0] > 17 && a[0] < w - 14 && a[1] > 12) label(ctx, String(tick), a[0] - 11, a[1], "#c6c7ef");
    }
    line(ctx, backLeft, topLeft, "#acb3e7a0", 1.15);
    line(ctx, backRight, frontRight, "#8fc6efc8", 1.2);
    line(ctx, frontLeft, frontRight, "#a7b8eec4", 1.2);
    const axes = [
      ["供地价差 DILS3", projectWorld(.36, front, 0), 0, compact ? 18 : 28, "#ede2fb", 54],
      ["工业生产率 ITFP", topLeft, 9, -15, "#d4d1ff", 54]
    ];
    if (!compact) axes.push(["年份", projectWorld(right, .22, 0), 31, 16, "#a8ddf4", 17]);
    for (const [name, p, dx, dy, hue, margin] of axes) {
      if (p[0] < -26 || p[0] > w + 26 || p[1] < -18 || p[1] > h + 14) continue;
      label(ctx, name, Math.min(w - margin, Math.max(margin, p[0] + dx)),
        Math.min(h - 10, Math.max(16, p[1] + dy)), hue, true);
    }

    const yearIndex = year - 2007;
    const activeRows = region === "all" ? records : records.filter(row => row.city.region === region);
    if (history) {
      for (const [key, color] of spaceRegions) {
        ctx.fillStyle = color;
        ctx.globalAlpha = .19;
        for (const row of activeRows) {
          if (row.city.region !== key) continue;
          row.rows.forEach((coordinate, index) => {
            if (index === yearIndex) return;
            const [x, y] = projectWorld(...coordinate);
            if (x >= 0 && x <= w && y >= 0 && y <= h) ctx.fillRect(x - .55, y - .55, 1.45, 1.45);
          });
        }
      }
      ctx.globalAlpha = 1;
    }

    const highlighted = activeRows.filter(row => row.city.id === selected || row.city.id === compare);
    if (trails) {
      for (const row of highlighted) {
        const positions = row.rows.map(coordinate => projectWorld(...coordinate));
        const hue = row.city.id === selected ? "#fff3bd" : "#a7baff";
        for (let i = 1; i < positions.length; i++) {
          line(ctx, positions[i - 1], positions[i], hue + (i > yearIndex ? "65" : "e0"), i > yearIndex ? 1 : 1.9);
        }
        for (const index of [0, yearIndex, 14]) {
          const [x, y] = positions[index];
          dot(ctx, x, y, index === yearIndex ? 4.7 : 2.4, hue, "#152139");
        }
      }
    }

    const hues = Object.fromEntries(spaceRegions.map(([key, color]) => [key, color]));
    const points = activeRows.map(row => ({
      city: row.city, top: projectWorld(...row.rows[yearIndex]), active: true
    })).sort((a, b) => b.top[2] - a.top[2]);
    for (const point of points) {
      const [x, y] = point.top;
      point.bottom = point.top;
      const hue = hues[point.city.region];
      const spotlight = point.city.id === selected || point.city.id === compare || point.city.id === hover;
      dot(ctx, x, y, spotlight ? 4.2 : compact ? 2.05 : 2.65, hue + (spotlight ? "ff" : "dc"),
        spotlight ? "#f5fbff" : null);
    }
    for (const point of points.filter(p => p.city.id === selected || p.city.id === compare || p.city.id === hover)) {
      const [x, y] = point.top;
      if (x < 13 || y < 21 || x > w - 13 || y > h - 10) continue;
      const primary = point.city.id === selected || point.city.id === hover;
      label(ctx, point.city.name.replace(/市$/, ""), Math.min(w - 22, Math.max(22, x)),
        y + (primary ? -13 : 13), primary ? "#fff5d0" : "#d9e2ff", true);
    }
    return points;
  }

  return {draw};
}
