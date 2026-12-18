/**
 * expression-visualizer-ts 公共导出入口
 * 外部业务项目只需从此文件引入核心类、工具函数与 TypeScript 类型即可。
 */
export { ExpressionVisualizer } from './expression-visualizer';

export {
  belong,
  inrange,
  equalText,
  buildScope,
  expressionToBlocks,
  blockToExpressionString,
  evaluateBlock,
} from './math-engine';

export type {
  ConstantValue,
  ExpressionChangeDetail,
  ExpressionInitedDetail,
  ExpressionVisualizerOptions,
  FuncItem,
  LocaleCode,
  MathBlockNode,
  OperatorItem,
  OperatorMode,
  ThemeMode,
  VariableItem,
  VariableListChangeDetail,
} from './types';
