# 维护与贡献规则

本仓库是李雨桐个人主页的源代码和内容仓库，不再作为 Academic Pages 通用模板维护。提交前应先判断变更属于“日常内容”还是“代码与发布基础设施”，两类变更使用不同流程。

## 一、日常内容变更

个人资料、教育经历、项目、实践、奖项、分享、笔记和技能等内容应通过仓库根目录的 `主页管理器.cmd` 修改。

- 公开内容统一写入 `_data/site_content.json`。
- 本机未公开内容保存在 `.site-manager/draft.json`，不得提交。
- 尚未正式发布的管理器候选由 `.site-manager/pending-publish.json` 绑定完整 SHA 与远端父提交；不得手改、删除或用手工提交冒充候选。
- 共享头像和网站独立头像分别由管理器写入 `images/profile-user.*` 与 `images/website-profile.*`；替换或移除成功后，管理器会清理不再引用的扩展版本。
- 项目、实践、分享、笔记和博客的每份附件可在管理器中选择原 PDF 或逐页图片。公开文件统一位于 `images/talk-documents/`；图片模式的原 PDF 仅保存在本机草稿缓存。
- 不要在首页、栏目页和简历模板中重复维护同一份个人资料。
- 求职意向使用共享资料的 `profile.jobIntention`，实习实践成果直接复用 `experiences`；选入网页简历的笔记使用原条目的 `showInCv` 开关，不复制正文。
- PDF 简历使用可选的 `cvDocuments` 数组，最多一项，附件仍由管理器控制公开范围。旧资料没有这个字段时继续有效；上传文件与从网页打印导出的 PDF 是两种独立方式。

首次站点迁移是一次性例外：只有远端仍处于程序记录的迁移基线时，管理器才允许提交经过人工核对的整套改造文件。首次迁移完成后，日常发布范围收窄为公开内容 JSON、头像、所选附件和由公开正文生成的 `reading/` 独立页。

## 二、代码与工作流变更

以下变更不得夹带在日常内容发布中：

- `tools/site-manager/` 和 `主页管理器.cmd`。
- `.github/workflows/`、`scripts/`、`package.json` 和构建配置。
- `_includes/`、`_layouts/`、`_pages/`、`_sass/`、`assets/` 等站点模板与样式。
- `_data/home_sections.json`、`_data/website_text.json` 等默认设置定义；用户对首页及说明文字的日常选择写入 `_data/site_content.json`。
- `README.md`、`维护主页说明.md`、`CONTRIBUTING.md` 等维护文档。

这类变更应在独立分支完成，查看完整 diff，并由另一位维护者或一次独立的人工审查确认后再合并。尤其不能在同一个候选提交中削弱工作流、审计脚本或内容规则，再依赖被修改后的检查为自己放行。

完成代码或工作流合并后，内容维护者应先同步最新 `master`，重新启动管理器，再继续日常发布。

## 三、验证要求

所有变更至少运行以下 Node.js 检查：

```powershell
node scripts/test-reading.mjs
node scripts/test-content.mjs
node scripts/test-item-links.mjs
node scripts/test-timeline.mjs
node scripts/test-site-manager.mjs
node scripts/validate-content.mjs
node scripts/audit-site.mjs --source
```

管理器集成测试只使用系统临时目录中的隔离工作树、本地 bare origin 和随机端口，不得改成连接真实 `origin` 的测试。

修改管理器或内容模型时还应运行语法检查：

```powershell
node --check tools/site-manager/server.mjs
node --check tools/site-manager/lib/content.mjs
node --check tools/site-manager/public/app.js
```

有 Ruby/Jekyll 环境时，继续验证实际构建产物：

```powershell
bundle install
bundle exec jekyll build
node scripts/audit-site.mjs --site _site
```

无法在本机执行 Jekyll 构建时，应在提交说明中明确记录，并等待 GitHub Actions 的构建与成品审计通过。不得把未执行的检查写成已通过。

## 四、发布限制

- 不得绕过候选验证，直接把内容或代码推送到 `master`。
- 通过主页管理器发布时，应等待 `site-manager-validation/**` 候选分支上的精确候选 SHA 通过完整检查，再由管理器更新 `master`。
- 不得把较早候选分支的成功结果用于新的提交。
- 不得为了通过发布而删除不明修改、使用破坏性重置或忽略冲突。
- 临时验证分支清理失败时，按管理器给出的完整分支名删除并复核。

以上规则是仓库维护政策。GitHub 侧还应配置分支规则和最小必要写权限，减少普通 Git 命令绕过管理器流程的可能。

## 五、PDF 规则

- 项目、实习与实践、分享与讲座、笔记与习题、科研学习以外均支持附件；可选择“原 PDF”或“逐页图片”，旧条目默认沿用图片方式。
- PDF 简历复用同一附件上传、确认、发布及回滚事务，并使用独立的条目归属；新增简历默认选择原 PDF，仍可改成逐页图片。取消公开后按同样规则移除当前公开附件。
- 只有勾选公开、且明确选择原 PDF 的附件，其 `documentPdf` 引用的 `images/talk-documents/<条目>/<版本>/document.pdf` 才允许进入公开提交和构建产物。
- 图片方式只发布 `documentPages` 引用的页面图片，不公开本机缓存中的原件。未公开条目的两种文件都不得进入公开提交。
- 原件与图片模式都应在编辑窗口检查预览；图片转换继续使用 Poppler。
- 资料链接允许外部网页、arXiv 和外部 PDF，并保留自动识别 / 手动类型选择。本地 PDF 仍必须经过附件上传，不手工添加 `/files/` 链接。
- 切换或移除仅影响当前公开树；旧历史、缓存和外部备份中的文件不会自动消失。

如确需重写历史以清除旧 PDF，必须单独评估影响并取得明确授权。不要在普通内容或代码贡献中执行强制推送。

## 六、提交前检查

1. 使用 `git status --short` 确认变更来源。
2. 确认日常内容与代码/工作流变更没有混在一起。
3. 运行适用于本次变更的测试、源审计和构建审计。
4. 检查没有未选择公开的 PDF、模板占位内容、失效站内链接和意外公开的本机文件。
5. 在提交说明中记录已执行的检查及未能执行的检查。
6. 通过候选验证或人工审查流程合并，不直接推送 `master`。

## 七、独立阅读页与转换依赖

- 正文保存在同一内容源的 `body`，格式为 `markdown` 或 `latex`。公开内容页由管理器生成到 `reading/<栏目>/<条目>/index.html`，无需自定义 Jekyll 插件。
- 每条阅读内容可选 `pageSlug` 自定义网址名称，留空继续使用 `id`；同栏目必须避免自定义名称与默认编号碰撞。变更网址时，由发布事务清理旧产物。`archived` 只改变列表归属，公开的独立页和所选附件继续保留。
- `website.cv` 控制网页简历及分项展示，`website.appearance` 仅接受固定配色字段及六位 HEX；隐藏页面不会撤回已经公开的附件。多份简历支撑材料使用可选 `cvMaterials` 数组并复用受控附件事务，不加入首页模块。
- 可选 `website.awards.visible` 是荣誉与奖项的全站展示开关，缺省沿用显示；关闭时覆盖首页、导航、栏目、简历和两种网站地图，不改变三类条目的逐项公开状态和局部开关。根目录 `sitemap.xml` 使用标准 Liquid，保留原生 sitemap 的集合、HTML 页面和静态 HTML/PDF 范围，并按此开关过滤奖项栏目。
- 可选 `website.timeline` 管理首页时间轴，缺省关闭，包含七种栏目来源、自定义事件、可视化方式与独立外观；手工事件的可选 `category` 用于自定义类别显示，筛选及配色仍归入 `custom`。图表类型仅由本地管理器选择，公开模板只输出 `view` 选定的面板；旧 `allowViewSwitch` 布尔字段保留兼容但不提供公开切换功能，缺少该样式所需日期时保留空状态，不回退到其他样式。原条目的可选 `timeline` 仅覆盖时间轴中的日期与纳入方式，不改原时间。公开 JSON 的 `website.timeline.rendered` 由同一解析器在发布事务中重新生成，成品使用标准 Liquid 展示，源审计逐项比较派生结果，成品审计核对所选面板及事件。手工草稿不得进入公开 JSON；日历只接纳精确到日的事件，进行中条目以本次发布日期为统计基准。
- `reading/` 是受管产物，不手工编辑；删除、取消公开、切换成外链或摘要时，发布事务同步移除产物。事务失败须恢复目录、内容 JSON、附件与暂存区。
- LaTeX 使用 Pandoc 的沙箱文档解析器，不运行 TeX 编译、系统命令或自定义过滤器。输入的未知命令必须被报告，不能依赖转换器默认静默丢弃。
- 本机已安装 ResearchBoost WSL 中的 Pandoc 3.1.3；Windows 管理器在没有本机 `pandoc` 时自动调用它。云端验证使用 Ubuntu 24.04 的同版软件包。
- Markdown、清理器与公式排版器已打包在 `tools/site-manager/vendor/reader.cjs`；公式样式和字体位于 `assets/reader/`，访客不需要连接 CDN。维护依赖时执行 `npm ci` 和 `npm run build:reader`，保留锁文件及许可文件。
- 独立页必须通过与 JSON 正文重新生成结果的逐文件比对；不可通过关闭审计或放开整个 PDF 目录来添加功能。
- 博客系列使用可选 `series` 和 `seriesOrder`，范围限于分享、笔记与科研学习以外三个栏目；系列导航只纳入公开且可阅读的篇目，归档保留阅读入口。
- 正文图片使用可选 `bodyImages` 受管引用，只支持上述三个栏目。原文件先存入 `.site-manager/body-images/`，只有公开站内正文中实际使用的本条目图片才可写入 `images/body-images/`。目录范围虽加入日常发布路径，仍须逐一核对条目归属、内容摘要、公开引用、文件格式和大小；源审计与成品审计不得放宽为整个目录可公开。删除或取消公开须纳入原有快照、暂存区和失败恢复事务。
