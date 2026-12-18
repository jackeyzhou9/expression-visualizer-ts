/**
 * 表达式解析与计算引擎（基于 mathjs + uuid）
 *
 * 职责：
 * 1. 维护与原项目一致的运算符映射（OPERATOR_MAP）与自定义函数集合（FUNC_SET）
 * 2. 提供表达式字符串 ↔ 内部可拖拽树（MathBlockNode[]）的双向转换
 * 3. 构建变量作用域（scope）并调用 mathjs.evaluate 进行实时求值
 */
import { v4 as uuidv4 } from 'uuid';
import {
  ConstantNode,
  FunctionNode,
  OperatorNode,
  SymbolNode,
  evaluate,
  parse,
  type MathNode as MathJsNode,
} from 'mathjs';
import type { ConstantValue, MathBlockNode, VariableItem } from './types';

/** 运算符符号 → mathjs 内部函数名映射表（与原项目完全一致） */
export const OPERATOR_MAP = new Map<string, string>([
  ['+', 'add'],
  ['-', 'subtract'],
  ['*', 'multiply'],
  ['/', 'divide'],
  ['>', 'larger'],
  ['<', 'smaller'],
  ['>=', 'largerEq'],
  ['<=', 'smallerEq'],
  ['==', 'equal'],
  ['!=', 'unequal'],
  ['and', 'and'],
  ['or', 'or'],
  ['xor', 'xor'],
  ['not', 'not'],
]);

/** 支持的自定义函数白名单（与原项目 funcMap 保持一致） */
export const FUNC_SET = new Set<string>([
  'equalText',
  'belong',
  'not belong',
  'inrange',
  'not inrange',
]);

/** 按语义分组的运算符集合（用于工具栏分类与配色） */
export const ARITH_OPS = new Set(['+', '-', '*', '/']);
export const CMP_OPS = new Set(['>', '<', '>=', '<=', '==', '!=']);
export const LOGIC_OPS = new Set(['and', 'or', 'xor', 'not']);

/**
 * 自定义函数：判断目标值是否包含在逗号分隔的枚举字符串中
 * @example belong('a', 'a,b,c') => true
 */
export function belong(val: unknown, str: string): boolean {
  try {
    return String(str)
      .split(',')
      .map(s => s.trim())
      .includes(String(val));
  } catch {
    return false;
  }
}

/**
 * 自定义函数：判断数值是否落在 "min-max" 闭区间内
 * @example inrange(5, '1-10') => true
 */
export function inrange(val: number, arrStr: string): boolean {
  try {
    const [min, max] = String(arrStr).split('-');
    return Number(val) >= Number(min) && Number(val) <= Number(max);
  } catch {
    return false;
  }
}

/**
 * 自定义函数：判断两个值转为字符串后是否完全相等
 * @example equalText('abc', 'abc') => true
 */
export function equalText(a: unknown, b: unknown): boolean {
  return String(a) === String(b);
}

/**
 * 将外部传入的 variables 数组转换为 mathjs.evaluate 所需的 scope 作用域对象
 * - 注入自定义函数：belong / inrange / equalText / notBelong / notInrange
 * - 兼容原项目逻辑：当 variable.isFn 为 belong/inrange 时自动取首值作为模拟测试值
 */
export function buildScope(variables: VariableItem[]): Record<string, unknown> {
  const scope: Record<string, unknown> = {
    belong,
    inrange,
    equalText,
    notBelong: (val: unknown, str: string) => !belong(val, str),
    notInrange: (val: number, arrStr: string) => !inrange(val, arrStr),
  };

  for (const variable of variables) {
    if (variable.isFn === 'belong' && typeof variable.test === 'string') {
      const [firstValue] = variable.test.split(',');
      scope[variable.name] = firstValue;
    } else if (variable.isFn === 'inrange' && typeof variable.test === 'string') {
      try {
        const arrs = JSON.parse(variable.test);
        const [min] = arrs;
        scope[variable.name] = min;
      } catch {
        scope[variable.name] = -1;
      }
    } else {
      scope[variable.name] = variable.test;
    }
  }

  return scope;
}

/* ============ AST 节点工厂函数 ============ */

/** 创建一个空的虚线占位插槽（等待用户拖入模块） */
export function createUnknownNode(index = 0): MathBlockNode {
  return {
    uuid: uuidv4(),
    type: 'ConstantNode',
    value: 'U',
    isUnknown: true,
    path: `args[${index}]`,
    index,
  };
}

/** 创建一个常数节点 */
export function createConstantNode(value: ConstantValue): MathBlockNode {
  return {
    uuid: uuidv4(),
    type: 'ConstantNode',
    value,
  };
}

/** 创建一个变量（符号）节点 */
export function createSymbolNode(name: string): MathBlockNode {
  return {
    uuid: uuidv4(),
    type: 'SymbolNode',
    name,
  };
}

/**
 * 创建一个运算符节点
 * - 一元运算符（not）只包含 1 个参数槽
 * - 二元运算符（+、>、and 等）包含左右 2 个参数槽，未传入的子节点默认用空插槽占位
 */
export function createOperatorNode(
  op: string,
  left?: MathBlockNode,
  right?: MathBlockNode
): MathBlockNode {
  if (op === 'not') {
    const arg0 = left ? { ...left, index: 0, path: 'args[0]' } : createUnknownNode(0);
    return {
      uuid: uuidv4(),
      type: 'OperatorNode',
      implicit: false,
      isPercentage: false,
      op,
      fn: OPERATOR_MAP.get(op) ?? op,
      args: [arg0],
    };
  }

  const arg0 = left ? { ...left, index: 0, path: 'args[0]' } : createUnknownNode(0);
  const arg1 = right ? { ...right, index: 1, path: 'args[1]' } : createUnknownNode(1);
  return {
    uuid: uuidv4(),
    type: 'OperatorNode',
    implicit: false,
    isPercentage: false,
    op,
    fn: OPERATOR_MAP.get(op) ?? op,
    args: [arg0, arg1],
  };
}

/** 创建一个二元自定义函数节点（如 equalText(a, b)、belong(a, b)） */
export function createFunctionNode(
  fnName: string,
  left?: MathBlockNode,
  right?: MathBlockNode
): MathBlockNode {
  const arg0 = left ? { ...left, index: 0, path: 'args[0]' } : createUnknownNode(0);
  const arg1 = right ? { ...right, index: 1, path: 'args[1]' } : createUnknownNode(1);
  return {
    uuid: uuidv4(),
    type: 'FunctionNode',
    implicit: false,
    isPercentage: false,
    fn: { name: fnName },
    args: [arg0, arg1],
  };
}

/* ============ 表达式字符串 ↔ 可视化块树 双向转换 ============ */

/**
 * 将外部传入的表达式字符串解析为内部可拖拽树（兼容原项目 _node2Blocks）
 *
 * 兼容处理说明：
 * 1. 自动将带空格的旧版函数名 `not belong(...)` / `not inrange(...)` 标准化后再交由 mathjs.parse 解析，
 *    解析完成后还原为展示名，避免 mathjs 语法报错。
 * 2. 自动解包 ParenthesisNode（括号层），因为可视化积木块本身已通过嵌套边框表达优先级。
 */
export function expressionToBlocks(expression: string): MathBlockNode[] {
  if (!expression || !expression.trim()) return [];

  const normalized = expression
    .replace(/\bnot\s+belong\s*\(/g, 'notBelong(')
    .replace(/\bnot\s+inrange\s*\(/g, 'notInrange(');

  const root = parse(normalized);
  let blocks: MathBlockNode[] = [];

  // 用 WeakMap 记录 mathjs 原始节点 → 内部 MathBlockNode 及其父节点的映射关系
  const ndMap = new WeakMap<MathJsNode, MathBlockNode>();
  const parentMap = new WeakMap<MathJsNode, MathJsNode | null>();

  root.traverse((nd: MathJsNode, path: string, parent: MathJsNode | null) => {
    const raw = nd as unknown as Record<string, unknown>;
    const uuid = uuidv4();
    const block: MathBlockNode = {
      uuid,
      type: nd.type as MathBlockNode['type'],
      path,
      name: typeof raw.name === 'string' ? raw.name : undefined,
      value: raw.value as ConstantValue | undefined,
      op: typeof raw.op === 'string' ? raw.op : undefined,
      fn: raw.fn as MathBlockNode['fn'],
      args: Array.isArray(raw.args) ? [] : undefined,
      implicit: Boolean(raw.implicit),
      isPercentage: Boolean(raw.isPercentage),
    };

    // 将标准化后的函数名还原为原组件的带空格名称，确保导出字符串与线上格式一致
    if (block.type === 'FunctionNode' && block.fn && typeof block.fn === 'object') {
      if (block.fn.name === 'notBelong') block.fn = { name: 'not belong' };
      else if (block.fn.name === 'notInrange') block.fn = { name: 'not inrange' };
    }

    ndMap.set(nd, block);
    parentMap.set(nd, parent);

    if (parent) {
      const parentBlock = ndMap.get(parent);
      if (!parentBlock) return;

      if (parentBlock.type === 'OperatorNode' || parentBlock.type === 'FunctionNode') {
        const idx = parseInt(path.replace('args[', ''), 10);
        block.index = idx;
        if (!parentBlock.args) parentBlock.args = [];
        parentBlock.args[idx] = block;
      } else if (parentBlock.type === 'ParenthesisNode') {
        // 遇到括号节点时直接向上挂到祖父节点，丢弃多余括号层
        const grandParent = parentMap.get(parent);
        if (!grandParent) {
          blocks = [block];
        } else {
          const grandParentBlock = ndMap.get(grandParent);
          if (grandParentBlock?.args && parentBlock.index !== undefined) {
            block.path = parentBlock.path;
            block.index = parentBlock.index;
            grandParentBlock.args[block.index] = block;
          }
        }
      }
    } else {
      blocks = [block];
    }
  });

  return blocks;
}

/**
 * 将内部 MathBlockNode 递归重建为 mathjs AST 节点（对齐原项目 _block2Node）
 * @param block 内部节点
 * @param forEval 为 true 时将带空格的函数名映射为合法标识符以便 mathjs.evaluate 执行
 * @returns 若子树中存在未填充的空插槽，返回 null
 */
function blockToMathNode(block: MathBlockNode, forEval = false): MathJsNode | null {
  if (block.type === 'ConstantNode' && !block.isUnknown) {
    return new ConstantNode(block.value);
  }
  if (block.type === 'SymbolNode' && block.name) {
    return new SymbolNode(block.name);
  }
  if (block.type === 'OperatorNode' && block.args) {
    const args: MathJsNode[] = [];
    for (let i = 0; i < block.args.length; i += 1) {
      const child = blockToMathNode(block.args[i], forEval);
      if (!child) return null;
      args.push(child);
    }
    return new OperatorNode(
      block.op as ConstructorParameters<typeof OperatorNode>[0],
      (typeof block.fn === 'string'
        ? block.fn
        : OPERATOR_MAP.get(block.op ?? '') ?? block.op) as ConstructorParameters<
        typeof OperatorNode
      >[1],
      args
    );
  }
  if (block.type === 'FunctionNode' && block.args) {
    const args: MathJsNode[] = [];
    for (let i = 0; i < block.args.length; i += 1) {
      const child = blockToMathNode(block.args[i], forEval);
      if (!child) return null;
      args.push(child);
    }
    let fnName = typeof block.fn === 'object' ? block.fn.name : String(block.fn ?? '');
    if (forEval) {
      if (fnName === 'not belong') fnName = 'notBelong';
      else if (fnName === 'not inrange') fnName = 'notInrange';
    }
    return new FunctionNode(fnName, args);
  }
  return null;
}

/** 将单个根节点序列化为标准表达式字符串 */
export function blockToExpressionString(block: MathBlockNode): string {
  const node = blockToMathNode(block, false);
  return node ? node.toString() : '';
}

/**
 * 序列化并实时求值
 * 返回与原项目 expression-changed 事件完全一致的三元组：{ expression, result, errMsg }
 */
export function evaluateBlock(
  block: MathBlockNode,
  variables: VariableItem[]
): { expression: string; result: unknown; errMsg: string } {
  const displayNode = blockToMathNode(block, false);
  const evalNode = blockToMathNode(block, true);
  if (!displayNode || !evalNode) {
    return { expression: '', result: '', errMsg: '' };
  }

  const expression = displayNode.toString();
  try {
    const scope = buildScope(variables);
    const result = evaluate(evalNode.toString(), scope);
    return { expression, result, errMsg: '' };
  } catch (err) {
    return {
      expression,
      result: '',
      errMsg: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 将用户输入字符串智能转换为 boolean / number / string 常数 */
export function parseConstantInput(raw: string): ConstantValue {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed !== '' && !Number.isNaN(Number(trimmed))) return Number(trimmed);
  return trimmed;
}

/** 格式化常数的显示文本（字符串加双引号，其余直接转文本） */
export function formatConstantDisplay(value: ConstantValue): string {
  return typeof value === 'string' ? `"${value}"` : String(value);
}
