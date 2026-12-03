# 供地与效率｜中国城市工业用地交互图谱

中国科学院大学《现代地图学 · 互联网地图学》2026 年实践作业。

**作者** 李芸（学号 202628006010001，专业 自然资源学）

研究 2007—2021 年工业用地价差与工业生产率在中国城市间的时空变化。包含 282 城、4,230 条真实观测。 [打开公开作品](https://yunli-arch.github.io/industrial-land-atlas-282/)

- 滚动叙事连接全国格局、三维数据空间和苏州、深圳的城市轨迹。
- 同年双地图采用跨年固定分级，DILS3 六级、ITFP 五级。
- 相似度地图支持省级与城市下钻、搜索和两城联动。线宽按当年标准化指标距离计算，省级读数取省内样本城市中位数。

## 本地运行

直接打开根目录 `index.html`。也可用 Python 3.10 或更新版本运行 `python build.py`，用 `data/` 里的数据重建 `dist/index.html`。根目录 `index.html` 同时是 GitHub Pages 的静态入口。前端使用 HTML、CSS、JavaScript、Canvas 和 WGS84／Albers 等积投影。

[数据与底图来源](data/README.md) · [课程 Issue 草稿与自查](course-issue.md) · [代码许可](LICENSE)

原创代码按 MIT 开放，数据及底图沿用各自来源与使用条件。交互参考香港大学的全球年度迁移数据探索器。 [香港大学示例](https://www.socsc.hku.hk/rhps/global-migration/)
