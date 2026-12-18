# expression-visualizer-ts

基于原 `expression-visualizer-web-component` 重构的**纯 TypeScript + HTML + CSS** 轻量级表达式可视化拖拽编辑器。

去掉了 `lit`、`@lit/localize` 与 Shadow DOM 隔离，保留 `mathjs` 与 `uuid` 核心能力，**100% 兼容线上旧版组件的表达式字符串、变量结构与事件协议**，同时采用紧凑嵌入式现代 UI，可直接放入表单或折叠面板中使用。

---

## 目录结构

```text
expression-visualizer-ts/
├── index.html                  # 嵌入式演示页（还原「Expression 1」场景）
├── package.json                # 依赖：mathjs、uuid、typescript、vite
├── tsconfig.json               # TypeScript 严格模式配置
├── vite.config.ts              # Vite 开发与构建配置
└── src/
    ├── index.ts                # 模块统一导出入口
    ├── types.ts                # 完整 TypeScript 类型定义
    ├── math-engine.ts          # 基于 mathjs 的解析、序列化、作用域构建与实时求值
    ├── tree-renderer.ts        # 纯 DOM 表达式树递归渲染器（替代 tree-component.ts）
    ├── expression-visualizer.ts# 核心组件类（生命周期、拖拽组合/替换/拆分、撤销、事件）
    ├── locales.ts              # 轻量多语言字典（zh-Hans / zh-Hant-HK / en）
    ├── styles.css              # 紧凑嵌入式样式（开放 --ev-* CSS 变量，支持浅/深色）
    └── main.ts                 # 演示页挂载脚本
```

---

## 本地运行与构建

```bash
npm install
npm run dev       # 启动本地开发预览（默认 http://localhost:5173）
npm run typecheck # 仅执行 TypeScript 类型检查
npm run build     # 类型检查并打包到 dist/
```

---

## 快速使用

### 1. 原生 HTML / TypeScript

```ts
import './src/styles.css';
import { ExpressionVisualizer } from './src';

const container = document.getElementById('expr-container')!;

const editor = new ExpressionVisualizer(container, {
  operatorMode: 'variable', // 'variable' | 'variableExpre' | 'default'
  locale: 'zh-Hans',        // 'zh-Hans' | 'zh-Hant-HK' | 'en'
  theme: 'light',           // 'light' | 'dark'
  hiddenExpression: true,   // 紧凑嵌入时隐藏顶部栏，仅保留底部表达式栏
  variables: [
    { name: 'ff', test: true, op: '==' },
    { name: 'v1', test: 10, op: '==', isHidden: true },
    { name: 'v2', test: 5, op: '>', isExpression: true, varib: 'v1' },
    { name: 'v5', test: 10, op: '==' },
  ],
  expression: 'ff == true',
  onExpressionChange: ({ expression, result, errMsg }) => {
    console.log('最新表达式:', expression, '计算结果:', result, '错误:', errMsg);
  },
});

// 销毁组件（释放全局快捷键监听）
// editor.destroy();
```

### 2. Vue 3 中接入示例

```vue
<template>
  <div ref="mountRef" />
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import 'expression-visualizer-ts/src/styles.css';
import { ExpressionVisualizer, type VariableItem } from 'expression-visualizer-ts';

const props = defineProps<{
  modelValue: string;
  variables: VariableItem[];
}>();
const emit = defineEmits<{
  (e: 'update:modelValue', val: string): void;
  (e: 'change', detail: { expression: string; result: unknown; errMsg: string }): void;
}>();

const mountRef = ref<HTMLElement | null>(null);
let editor: ExpressionVisualizer | null = null;

onMounted(() => {
  if (!mountRef.value) return;
  editor = new ExpressionVisualizer(mountRef.value, {
    operatorMode: 'variable',
    hiddenExpression: true,
    variables: props.variables,
    expression: props.modelValue,
    onExpressionChange: detail => {
      emit('update:modelValue', detail.expression);
      emit('change', detail);
    },
  });
});

// 外部回填表达式时同步更新（内部已做同值防死循环保护）
watch(() => props.modelValue, val => editor?.setExpression(val ?? '', false));
watch(() => props.variables, vars => editor?.setOptions({ variables: vars }), { deep: true });

onUnmounted(() => editor?.destroy());
</script>
```

### 3. React 中接入示例

```tsx
import { useEffect, useRef } from 'react';
import 'expression-visualizer-ts/src/styles.css';
import { ExpressionVisualizer, type VariableItem } from 'expression-visualizer-ts';

export function ExpressionField({
  value,
  variables,
  onChange,
}: {
  value: string;
  variables: VariableItem[];
  onChange: (expr: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const instRef = useRef<ExpressionVisualizer | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    instRef.current = new ExpressionVisualizer(ref.current, {
      operatorMode: 'variable',
      hiddenExpression: true,
      variables,
      expression: value,
      onExpressionChange: ({ expression }) => onChange(expression),
    });
    return () => instRef.current?.destroy();
  }, []);

  useEffect(() => {
    instRef.current?.setExpression(value ?? '', false);
  }, [value]);

  useEffect(() => {
    instRef.current?.setOptions({ variables });
  }, [variables]);

  return <div ref={ref} />;
}
```

---

## 兼容线上旧组件（`expression-visualizer-web-component`）说明

为保证线上历史数据与业务代码可以零成本平滑切换，本项目在**表达式字符串格式**、**配置属性**和**事件协议**三个层面均做了向后兼容：

### 1. 表达式传入方式（完全兼容旧版字符串）

支持以下 4 种传入方式，且所有历史存储的表达式字符串均可直接解析为可视化积木块：

```ts
// 方式 A：初始化时传入
const editor = new ExpressionVisualizer(el, {
  expression: '(v2 > v1) + (v5 == 10)',
  variables,
});

// 方式 B：通过 setExpression 动态回填（如编辑态接口返回后）
editor.setExpression('(ff == true) and ((v2 > v1) or (v5 == 10))');

// 方式 C：通过 setOptions 批量更新（同时更新变量与表达式）
editor.setOptions({
  variables: nextVariables,
  expression: '(1)*(2+3)>0 and equalText(variable4, "abc")',
});

// 方式 D：兼容旧版 Web Component 直接属性赋值风格
editor.expression = 'ff == true';
```

**已验证兼容的线上表达式格式清单：**

| 表达式类型 | 示例字符串 | 说明 |
| --- | --- | --- |
| 简单比较 | `ff == true`、`v5 == 10` | 直接渲染为单个条件块 |
| 变量互比 | `v2 > v1` | 适配 `variableExpre` 模式 |
| 算术 + 比较混合 | `(v2 > v1) + (v5 == 10)` | 自动按优先级解包括号并多层嵌套 |
| 逻辑嵌套 | `(ff == true) and ((v2 > v1) or not (v5 == 10))` | 支持 `and` / `or` / `xor` / 一元 `not` |
| 文本相等函数 | `equalText(status, "online")` | 内置 `equalText` 求值函数 |
| 枚举包含函数 | `belong(v5, "10,20,30")`、`not belong(v5, "1,2")` | 自动兼容带空格的 `not belong` 语法 |
| 区间范围函数 | `inrange(v5, "1-20")`、`not inrange(v5, "1-5")` | 自动兼容带空格的 `not inrange` 语法 |
| 空值清空 | `""` | 传入空字符串时自动清空画布 |

> **防死循环保护**：与旧版一致，若宿主监听 `expression-changed` 后把 `detail.expression` 回写到 `setExpression` / `editor.expression`，内部会自动比对是否与当前值相同，相同则直接跳过，不会触发重复渲染或死循环。

### 2. 旧版属性与事件对照表

| 旧版 `<expression-visualizer-web-component>` | 新版 `ExpressionVisualizer` | 兼容状态 |
| --- | --- | --- |
| `.theme` (`'light' \| 'dark'`) | `options.theme` | 完全一致 |
| `.locale` (`'zh-Hant-HK' \| 'zh-Hans' \| 'en'`) | `options.locale` | 完全一致（默认 `'zh-Hans'`） |
| `.hiddenexpression`（全小写） | `options.hiddenExpression` / `options.hiddenexpression` | **双写兼容** |
| `.hiddenConstant` | `options.hiddenConstant` | 完全一致 |
| `.constantList` | `options.constantList` | 完全一致 |
| `.expression` | `options.expression` / `setExpression()` / `editor.expression = ...` | 完全一致 |
| `.operators` | `options.operators` | 完全一致（自动按白名单过滤） |
| `.funcs` | `options.funcs` | 完全一致（自动按白名单过滤） |
| `.variables` | `options.variables` | 完全一致（含 `isExpression`、`varib`、`isHidden`、`op`、`isFn`） |
| `.operatorMode` | `options.operatorMode` | 完全一致（`'default' \| 'variable' \| 'variableExpre'`） |
| `@expression-inited` | `onInited` 回调 + 容器派发 `expression-inited` 事件 | 完全一致（`detail: { hasMath: true }`） |
| `@expression-changed` | `onExpressionChange` 回调 + 容器派发 `expression-changed` 事件 | 完全一致（`detail: { expression, result, errMsg }`） |
| `@variableList-changed` | `onVariableListChange` 回调 + 容器派发 `variableList-changed` 事件 | 完全一致（`detail: { constantList }`） |

---

## 实例方法 API

| 方法 | 参数 | 说明 |
| --- | --- | --- |
| `setOptions(options)` | `Partial<ExpressionVisualizerOptions>` | 动态更新任意配置项并重新渲染 |
| `setExpression(expr, recordHistory?)` | `expr: string, recordHistory?: boolean` | 传入表达式字符串并解析为可视化积木块 |
| `getState()` | 无 | 返回 `{ expression, result, errMsg, blocks }` 当前快照 |
| `undo()` | 无 | 撤销上一步画布操作（也支持快捷键 `Ctrl/⌘ + Z`） |
| `clear()` | 无 | 清空画布中的所有表达式块 |
| `destroy()` | 无 | 卸载 DOM 并释放全局键盘监听 |

---

## 样式定制（无 Shadow DOM 隔离）

组件所有样式均使用 `.ev-*` 前缀并通过 CSS 变量暴露，宿主页面可直接覆盖变量融入自身设计系统：

```css
/* 示例：在业务页面中微调主色、圆角与画布高度 */
.my-form-panel .ev-root {
  --ev-primary: #2563eb;
  --ev-primary-h: #1d4ed8;
  --ev-radius: 8px;
}

.my-form-panel .ev-canvas {
  min-height: 160px;
  max-height: 260px;
}
```
