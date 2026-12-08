# Thread Forge

Browser-based engineering prototype for FDM single-start right-hand male and through-hole female threads. This is not a bottle-cap adapter or a sealing design. Lengths are millimetres. Female clearance is the **per-side radial** offset of the entire tooth envelope; a 0.20 mm radial gap corresponds to a 0.40 mm diameter difference, not a 0.20 mm normal clearance at an angled flank.

## Checks

- Run `npm install`, `npm run dev` or `npm run build`.
- Run `node strength.test.mjs` for the load-screen arithmetic and out-of-range behavior.
- The axial screw motion links rotation and travel: one complete turn advances one pitch. The preview section is schematic at leads and runout unless experimental release notes state otherwise.
- The print check estimates the nominal flank angle; inspect the slicer for both parts, especially starts, ends, and top/bottom layers.
- The two formats are not interchangeable: STL is the triangulated print output; STP/STEP is a CAD solid output. Before committing downstream work, open each part separately in a CAD reader and verify diameters and through hole.

## Axial load screening

Outputs are single-loaded-thread, concentric and short-duration example scenarios and minimum of modeled modes, not a safe working or guaranteed failure load. The computed modes are male/female thread stripping and two shell-only net-section tension checks. The latter assumes the female ring also transfers load axially. The estimate does not model thread bending, ring splitting, local defects, layer-interface peel, multi-thread load sharing, infill patterns, or time/temperature dependencies. Inspect the slicer for continuous walls. Infill percentage remains a condition descriptor; there is no strength credit in the screened shell. Set the effective axial tensile and stripping shear strengths using coupons from the same process if available; demo numbers are arbitrary inputs to convey sensitivity and not material datasheet values.

- [Prusa: modeling for 3D printing](https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135)
- [NASA Fastener Design Manual: tapped-hole pullout model](https://ntrs.nasa.gov/citations/19900009424), model context, not a printed-part standard.
- [Directional shear and tensile testing of printed PLA](https://link.springer.com/article/10.1007/s00170-020-06138-4)
- [Comparative directional analysis of printed PLA and PETG](https://www.mdpi.com/2073-4360/16/13/1868)

## Run locally

Install Node.js 22 and run `npm ci`, then `npm run dev`. For a static build, use `npm run build`. The browser performs CAD generation locally; no backend or API key is required.

## Online

[Open Thread Forge on GitHub Pages](https://shkinsem.github.io/Thread-Forge/).

## 配置管理

当前有效的几何、打印强度与导出部件选择会保存在当前浏览器。可另外命名与覆盖 5 个配置槽。导出 JSON 保存的是当前配置；导入会加载到工作区，不会覆盖原有配置槽。不同浏览器、隐私模式与不同站点间不会共享浏览器存储。

## 锁定母环外径

左侧「母环外径」旁点「锁定」，再拖动公牙轮廓或修改螺纹基准直径；配合间隙不会因改基准径而改变，壁厚自动调整。母环壁厚不得低于 0.5 mm（这是工具几何下限，不是强度建议）。锁定状态随自动保存、配置槽和 JSON 保存。旧 JSON 没有锁定记录时按解锁加载。

## 编辑端面倒角

公件、母环在上下两端各能独立设置内外缘倒角；公件为实心时只有外缘。重叠处可先把进度拖到旋出端。角点悬停才显示固定屏幕大小的小圆点，生成倒角后也可直接拖斜边。往件内拖增大 45° 倒角；双击输入精确值，0 取消。剖面的两侧编辑的是同一圈边。倒角写入配置、3D 预览和导出实体，不改变母环锁定外径，对位标记与同边倒角共用端面时，尺寸受可见缺口的几何余量约束。

## 完全旋入对位点

默认关闭。开启后，母环外沿和公件通孔内沿在同一方位各切一个深 0.4 mm 的圆弧缺口。公件没有足够大的通孔时保留端面浅凹点，不切牙面。可直接输入直径，留空用默认尺寸；上限随可用壁厚和倒角计算。设置同步写入配置、3D、STEP 和 STL。它是目视对位记号，不是实体止挡。

## 发布前浏览器验收

`main` 的提交会触发 GitHub Pages 发布。界面变更先在分支运行生产构建（`npm ci && npm run build && npm run preview`），用浏览器看桌面、窄桌面与手机宽度的页面；检查轮廓不空白、无脚本错误，切换剖面/单牙/3D，操作旋合滑条、配置和 STL/STEP 下载。任何异常都先修复，再复查同一构建，最后才更新 `main`。发布后再回看公开网址。仅构建和单元测试通过不算界面验收。
