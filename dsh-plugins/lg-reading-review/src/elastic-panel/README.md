# Elastic Panel Resize

独立示例是一块空白面板。鼠标靠近左边缘会出现把手，拖动改变宽度，拖出边界后松手会回弹。触屏可以直接按住边缘拖动。

## 本地预览

在本目录运行以下命令，打开 `http://127.0.0.1:8188/`。原生示例只需要浏览器和本地静态文件服务。

```sh
python3 -m http.server 8188 --bind 127.0.0.1
```

## React

将本组件目录复制到独立的 React 项目，在该项目内安装依赖。运行随附的 `react-example.html` 还需要 Vite 开发服务器。

```sh
npm install react react-dom
npm install -D vite
npx vite --open /react-example.html
```

以上预览命令在含有 `react-example.html` 的目录执行。已有 React 项目可直接在页面中使用组件。

```tsx
import { ElasticPanelResize } from './ElasticPanelResize'

export default function App() {
  return <ElasticPanelResize />
}
```

可选属性 `height` 接受像素数或 CSS 长度，默认保持正方形。`reducedMotion` 接受布尔值，省略时跟随系统。`label` 设置分隔条的无障碍名称。改变这些属性会保留当前宽度。

## 其他入口

| 环境 | 入口 | 使用 |
| --- | --- | --- |
| Vue 3 | `entries/ElasticPanelResize.vue` | 导入默认组件，在模板中使用 `<ElasticPanelResize />` |
| Svelte | `entries/ElasticPanelResize.svelte` | 导入默认组件，使用 `<ElasticPanelResize />` |
| Solid | `entries/ElasticPanelResize.solid.tsx` | 导入同名导出，使用 Solid 的 JSX 编译配置 |
| Preact | `entries/ElasticPanelResize.preact.tsx` | 导入同名导出，使用 Preact 的自动 JSX runtime |
| Vanilla | `entries/vanilla.js` | 调用 `ElasticPanelResize(host, options)`，在宿主移除时调用实例的 `destroy()` |

各入口使用宿主项目的框架依赖。布局、纹理、SVG、指针和键盘交互均在 `ElasticPanelResizeEngine.js` 中。该文件可以作为 ES 模块直接加载。组件类型见同名的 `.d.ts`，框架的挂载与更新由 `motion-runtime.ts` 管理。

```js
import { ElasticPanelResize } from './entries/vanilla.js'
const instance = ElasticPanelResize(document.querySelector('main'), { height: 480 })
instance.update({ height: 600, reducedMotion: true })
instance.destroy()
```

## 键盘与阅读器集成

Tab 聚焦把手。左、右箭头每次调整两个百分点，按住 Shift 调整六个百分点。Home 将右侧面板调至最宽，End 调至最窄。双击或空闲时按 Escape 重置；拖动中按 Escape 则恢复到这次按下之前的宽度。把手获得焦点时，Cmd+C 或 Ctrl+C 可以复制名义宽度百分比。屏幕阅读器会播报复制结果。

独立示例默认右侧面板占 61.35%，范围为 50% 至 72.4%，另留 17px 右边距。Reading Review 调用同一核心的 `mountElasticDivider`，使 Review 默认占工作区的 34%，可调至 26% 至 58%。阅读器自身宽度在 540px 及以下时改为上下布局。

若要在其他现有布局中挂载分隔条，给容器设置 `position: relative`，以 `--lg-elastic-edge` 作为两列的分界。传入该容器和右侧面板元素，并在卸载时调用返回实例的 `destroy()`。宽度约束的 `min`、`initial` 和 `max` 表示分界线到左侧的距离占比。

