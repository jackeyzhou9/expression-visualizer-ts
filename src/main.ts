/**
 * 本地演示页入口脚本（对应 index.html）
 * 演示如何像旧版组件一样传入 variables 与 expression，并监听 expression-changed 事件。
 */
import './styles.css';
import { ExpressionVisualizer } from './expression-visualizer';
import type { LocaleCode, OperatorMode, ThemeMode, VariableItem } from './types';

/** 模拟业务变量（与原项目 demo-helper 及线上触发限制场景一致） */
const DEMO_VARIABLES: VariableItem[] = [
  { name: 'ff', test: true, op: '==', isHidden: false },
  { name: 'v1', test: 10, op: '==', isExpression: false, varib: '10', isHidden: true },
  { name: 'v2', test: 5, op: '>', isExpression: true, varib: 'v1', isHidden: false },
  { name: 'v5', test: 10, op: '==', isExpression: false, varib: '10', isHidden: false },
];

const mountEl = document.querySelector<HTMLElement>('#visualizerMount');
if (!mountEl) throw new Error('Missing #visualizerMount');

const logEl = document.querySelector<HTMLElement>('#eventLog');
const modeSeg = document.querySelector<HTMLElement>('#modeSeg');
const presetSelect = document.querySelector<HTMLSelectElement>('#presetSelect');
const localeSelect = document.querySelector<HTMLSelectElement>('#localeSelect');
const themeBtn = document.querySelector<HTMLButtonElement>('#themeBtn');

let currentTheme: ThemeMode = 'light';

// 初始化可视化表达式编辑器
const visualizer = new ExpressionVisualizer(mountEl, {
  theme: currentTheme,
  locale: 'zh-Hans',
  operatorMode: 'variable',
  hiddenExpression: true,
  hiddenConstant: false,
  variables: DEMO_VARIABLES,
  constantList: [3, 4, 10],
  // 直接传入线上标准表达式字符串，内部通过 mathjs 自动解析为积木块
  expression: 'ff == true',
  onExpressionChange: detail => {
    if (logEl) {
      logEl.textContent = JSON.stringify(detail);
    }
  },
});

// 演示：切换 operatorMode（触发限制精简 / 完整表达式 / 自由组合）
modeSeg?.addEventListener('click', e => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
  if (!btn?.dataset.mode) return;
  const mode = btn.dataset.mode as OperatorMode;
  modeSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
  visualizer.setOptions({ operatorMode: mode });
});

// 演示：动态传入不同格式的旧版线上表达式字符串
presetSelect?.addEventListener('change', () => {
  const val = presetSelect.value;
  if (val === 'single') {
    visualizer.setExpression('ff == true');
  } else if (val === 'nested') {
    visualizer.setExpression('(ff == true) and ((v2 > v1) or (v5 == 10))');
  } else if (val === 'arith') {
    visualizer.setOptions({
      operatorMode: 'variableExpre',
      expression: '(v2 > v1) + (v5 == 10)',
    });
    modeSeg?.querySelectorAll('button').forEach(b =>
      b.classList.toggle('on', b.dataset.mode === 'variableExpre')
    );
  } else if (val === 'func') {
    visualizer.setOptions({
      operatorMode: 'variableExpre',
      expression: '(v2 > v1) and belong(v5, "10,20,30")',
    });
    modeSeg?.querySelectorAll('button').forEach(b =>
      b.classList.toggle('on', b.dataset.mode === 'variableExpre')
    );
  }
});

// 演示：切换语言（zh-Hans / zh-Hant-HK / en）
localeSelect?.addEventListener('change', () => {
  visualizer.setOptions({ locale: localeSelect.value as LocaleCode });
});

// 演示：切换浅色 / 深色主题
themeBtn?.addEventListener('click', () => {
  currentTheme = currentTheme === 'light' ? 'dark' : 'light';
  themeBtn.textContent = currentTheme === 'dark' ? '深色' : '浅色';
  visualizer.setOptions({ theme: currentTheme });
});
