/**
 * 纯 DOM 表达式树渲染器
 * 替代原项目的 Lit 子组件 tree-component.ts，去除 Shadow DOM 嵌套开销，
 * 直接通过纯函数递归输出语义化 HTML 字符串，事件由外层画布统一委托处理。
 */
import { ARITH_OPS, LOGIC_OPS, formatConstantDisplay } from './math-engine';
import type { LocaleDict } from './locales';
import type { MathBlockNode, OperatorMode } from './types';

/** 积木块左侧的 6 点拖拽手柄图标（仅在悬停时高亮） */
const GRIP_SVG = `<span class="ev-grip" aria-hidden="true"><svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor"><circle cx="2" cy="2.5" r="1.1"/><circle cx="6" cy="2.5" r="1.1"/><circle cx="2" cy="6" r="1.1"/><circle cx="6" cy="6" r="1.1"/><circle cx="2" cy="9.5" r="1.1"/><circle cx="6" cy="9.5" r="1.1"/></svg></span>`;

/** HTML 特殊字符转义，防止变量名或字符串常数引发 XSS 或标签错乱 */
export function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, ch => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return ch;
    }
  });
}

/** 根据运算符语义返回对应的样式类名（logic / arith / cmp） */
function getOpClass(op: string): string {
  if (LOGIC_OPS.has(op)) return 'logic';
  if (ARITH_OPS.has(op)) return 'arith';
  return 'cmp';
}

/** 树渲染上下文 */
export interface RenderTreeContext {
  /** 当前操作模式（决定叶子节点是否允许单独拖拽与编辑） */
  operatorMode: OperatorMode;
  /** 当前语言字典 */
  dict: LocaleDict;
  /** 正在双击行内编辑的常数节点 uuid（无编辑态时为 null） */
  editingConstId: string | null;
}

/**
 * 递归渲染单个 MathBlockNode 为可视化积木 HTML
 *
 * 设计要点：
 * - depth 0/1/2/3 对应递进浅底色，多层嵌套时视觉边界依然清晰
 * - 在 variable / variableExpre 模式下，叶子节点（变量/常数）锁定为不可单独拖拽，
 *   只能随所属条件表达式整体拖拽（与原组件 variablemode 行为完全一致）
 * - data-slot-id 标识空插槽；data-rep="1" 标识允许被拖拽替换的嵌套子节点
 */
export function renderBlockTree(
  node: MathBlockNode,
  ctx: RenderTreeContext,
  depth = 0
): string {
  const lockedLeaf = ctx.operatorMode === 'variable' || ctx.operatorMode === 'variableExpre';
  const depthCls = depth > 0 ? ` depth-${Math.min(depth, 3)}` : '';

  // 1. 常数节点 / 空插槽
  if (node.type === 'ConstantNode') {
    if (node.isUnknown) {
      return `<span class="ev-slot" data-slot-id="${escapeHtml(node.uuid)}">${escapeHtml(ctx.dict.dropHere)}</span>`;
    }
    if (ctx.editingConstId === node.uuid) {
      return `<input class="ev-inline-inp" data-edit-id="${escapeHtml(node.uuid)}" value="${escapeHtml(String(node.value ?? ''))}" />`;
    }
    const draggable = !lockedLeaf;
    const replaceable = depth > 0 && !lockedLeaf ? '1' : '0';
    return `<span class="ev-block ev-leaf const${lockedLeaf ? ' locked' : ' editable'}" data-node-id="${escapeHtml(node.uuid)}" data-rep="${replaceable}" draggable="${draggable}">${escapeHtml(formatConstantDisplay(node.value ?? ''))}</span>`;
  }

  // 2. 变量（符号）节点
  if (node.type === 'SymbolNode') {
    const draggable = !lockedLeaf;
    const replaceable = depth > 0 && !lockedLeaf ? '1' : '0';
    return `<span class="ev-block ev-leaf sym${lockedLeaf ? ' locked' : ''}" data-node-id="${escapeHtml(node.uuid)}" data-rep="${replaceable}" draggable="${draggable}">${escapeHtml(node.name ?? '')}</span>`;
  }

  // 3. 运算符节点（支持一元 not 与所有二元算术/比较/逻辑运算符）
  if (node.type === 'OperatorNode' && node.args) {
    const op = node.op ?? '';
    const opCat = getOpClass(op);
    // 锁定模式下的原子比较条件（如 ff == true、v2 > v1），运算符使用轻量无底色样式更清爽
    const isAtomicCond =
      lockedLeaf &&
      opCat === 'cmp' &&
      node.args.every(
        arg => arg.type === 'SymbolNode' || (arg.type === 'ConstantNode' && !arg.isUnknown)
      );
    const opCls = isAtomicCond ? 'plain-cmp' : opCat;
    const replaceable = depth > 0 ? '1' : '0';

    if (op === 'not') {
      return `<span class="ev-block${depthCls}" data-node-id="${escapeHtml(node.uuid)}" data-rep="${replaceable}" draggable="true">${GRIP_SVG}<span class="ev-op ${opCls}">${escapeHtml(op)}</span>${renderBlockTree(node.args[0], ctx, depth + 1)}</span>`;
    }

    return `<span class="ev-block${depthCls}" data-node-id="${escapeHtml(node.uuid)}" data-rep="${replaceable}" draggable="true">${GRIP_SVG}${renderBlockTree(node.args[0], ctx, depth + 1)}<span class="ev-op ${opCls}">${escapeHtml(op)}</span>${renderBlockTree(node.args[1], ctx, depth + 1)}</span>`;
  }

  // 4. 自定义函数节点（如 equalText(a, b)、belong(a, b)）
  if (node.type === 'FunctionNode' && node.args) {
    const fnName = typeof node.fn === 'object' ? node.fn.name : String(node.fn ?? '');
    const fnLabel = ctx.dict.funcs[fnName] ?? fnName;
    const replaceable = depth > 0 ? '1' : '0';
    return `<span class="ev-block${depthCls}" data-node-id="${escapeHtml(node.uuid)}" data-rep="${replaceable}" draggable="true">${GRIP_SVG}<span class="ev-op fn">${escapeHtml(fnLabel)}</span><span class="ev-punct">(</span>${renderBlockTree(node.args[0], ctx, depth + 1)}<span class="ev-punct">,</span>${renderBlockTree(node.args[1], ctx, depth + 1)}<span class="ev-punct">)</span></span>`;
  }

  // 5. 括号节点兜底解包
  if (node.type === 'ParenthesisNode' && node.content) {
    return renderBlockTree(node.content, ctx, depth);
  }

  return `<span class="ev-leaf">UNKNOWN</span>`;
}

/**
 * 对表达式字符串做轻量语法高亮（用于顶部/底部预览栏）
 * 仅对运算符与自定义函数着色，保持视觉克制、易扫读
 */
export function highlightExpression(expr: string): string {
  const tokens =
    expr.match(
      /"[^"]*"|\b(?:equalText|not belong|belong|not inrange|inrange|and|or|xor|not)\b|>=|<=|==|!=|[+\-*/><(),]|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_]\w*\b|\s+/g
    ) ?? [expr];

  return tokens
    .map(tok => {
      if (/^(?:and|or|xor|not|>=|<=|==|!=|[+\-*/><])$/.test(tok)) {
        return `<span class="ev-tok-op">${escapeHtml(tok)}</span>`;
      }
      if (/^(?:equalText|not belong|belong|not inrange|inrange)$/.test(tok)) {
        return `<span class="ev-tok-fn">${escapeHtml(tok)}</span>`;
      }
      return escapeHtml(tok);
    })
    .join('');
}
