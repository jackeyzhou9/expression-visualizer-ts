/**
 * 操作模式（与原 expression-visualizer-web-component 完全一致）
 * - 'default': 自由组合模式，点击属性生成单个变量节点，显示常量列表，允许拖拽单个变量/常数及双击编辑常数
 * - 'variable': 变量条件模式，仅显示逻辑运算符（and/or/xor/not），点击属性生成「变量 运算符 测试值」完整条件块，内部叶子锁定不可拆
 * - 'variableExpre': 变量表达式模式，显示全部运算符与函数，支持变量对比变量（如 v2 > v1）或变量对比常数（如 v5 == 10）
 */
export type OperatorMode = 'default' | 'variable' | 'variableExpre';

/** 画布主题模式 */
export type ThemeMode = 'light' | 'dark';

/** 内置语言代码（对应原项目 lit-localize 的语言码） */
export type LocaleCode = 'zh-Hans' | 'zh-Hant-HK' | 'en';

/** 允许的常数类型 */
export type ConstantValue = string | number | boolean;

/** 工具栏运算符配置项 */
export interface OperatorItem {
  /** 运算符名称，如 '+', '-', '>', '==', 'and', 'or', 'xor', 'not' */
  name: string;
}

/** 工具栏自定义函数配置项 */
export interface FuncItem {
  /** 函数名称，支持 'equalText' | 'belong' | 'not belong' | 'inrange' | 'not inrange' */
  name: string;
}

/**
 * 属性/变量配置项（100% 兼容原组件 variables 数据结构）
 */
export interface VariableItem {
  /** 变量名，如 'ff'、'v1'、'v2' */
  name: string;
  /** 用于实时求值验证的测试值（或 belong 的逗号分隔值 / inrange 的区间字符串） */
  test: ConstantValue;
  /** 在 variableExpre 模式下，是否以「变量 op 另一变量」的形式生成表达式块 */
  isExpression?: boolean;
  /** 当 isExpression 为 true 时，右侧对比的变量名（如 'v1'） */
  varib?: string;
  /** 是否在属性列表按钮中隐藏（常用于仅作为被引用目标的参考变量，如 v1） */
  isHidden?: boolean;
  /** 默认比较运算符，如 '=='、'>'、'>=' */
  op?: string;
  /** 是否以函数块形式生成，如 'belong'、'inrange'、'equalText' */
  isFn?: string;
}

/**
 * 表达式可视化树的内部节点结构（由 mathjs AST 转换而来，每个节点带唯一 uuid 便于拖拽定位）
 */
export interface MathBlockNode {
  /** 节点唯一标识（UUID），用于拖拽 sourceId / targetId 查找 */
  uuid: string;
  /** 对应 mathjs 的节点类型 */
  type: 'ConstantNode' | 'SymbolNode' | 'OperatorNode' | 'FunctionNode' | 'ParenthesisNode';
  /** 是否为待拖入的空插槽（原项目中用 value: 'U' + isUnknown: true 表示） */
  isUnknown?: boolean;
  /** SymbolNode 的变量名 */
  name?: string;
  /** ConstantNode 的常数值 */
  value?: ConstantValue;
  /** OperatorNode 的运算符符号，如 '+'、'and' */
  op?: string;
  /** OperatorNode 的函数名（如 'add'）或 FunctionNode 的函数描述对象（{ name: 'belong' }） */
  fn?: string | { name: string };
  /** OperatorNode / FunctionNode 的子节点参数数组 */
  args?: MathBlockNode[];
  /** ParenthesisNode 的内部节点（转换时会解包丢弃括号层） */
  content?: MathBlockNode;
  /** 在父节点中的路径，如 'args[0]'、'args[1]' */
  path?: string;
  /** 在父节点 args 数组中的下标 */
  index?: number;
  /** 兼容 mathjs OperatorNode 字段 */
  implicit?: boolean;
  /** 兼容 mathjs OperatorNode 字段 */
  isPercentage?: boolean;
}

/** expression-changed 事件与回调的载荷 */
export interface ExpressionChangeDetail {
  /** 序列化后的标准表达式字符串；存在多块或空插槽时为空字符串 '' */
  expression: string;
  /** 使用 mathjs.evaluate 结合 variables.test 计算出的实时结果 */
  result: unknown;
  /** 计算或解析出错时的错误信息，无错时为空字符串 '' */
  errMsg: string;
}

/** variableList-changed 事件与回调的载荷 */
export interface VariableListChangeDetail {
  /** 最新的常量列表 */
  constantList: ConstantValue[];
}

/** expression-inited 事件与回调的载荷（兼容原组件异步加载 mathjs 的初始化事件） */
export interface ExpressionInitedDetail {
  hasMath: boolean;
}

/**
 * ExpressionVisualizer 初始化与动态更新配置项
 */
export interface ExpressionVisualizerOptions {
  /** 主题：'light'（默认） | 'dark' */
  theme?: ThemeMode;
  /** 语言：'zh-Hans'（默认） | 'zh-Hant-HK' | 'en' */
  locale?: LocaleCode;
  /** 是否隐藏顶部表达式预览栏（紧凑嵌入式默认 true，仅保留底部状态栏） */
  hiddenExpression?: boolean;
  /** @deprecated 兼容原组件小写属性名 hiddenexpression，与 hiddenExpression 等价 */
  hiddenexpression?: boolean;
  /** 是否隐藏工具栏中的常数输入框 */
  hiddenConstant?: boolean;
  /** 常量快捷列表（在 default 模式下展示） */
  constantList?: ConstantValue[];
  /** 初始或外部传入的表达式字符串，内部通过 mathjs.parse 自动转为可视化积木块 */
  expression?: string;
  /** 允许显示的运算符列表 */
  operators?: OperatorItem[];
  /** 允许显示的自定义函数列表 */
  funcs?: FuncItem[];
  /** 属性/变量列表（同时用于按钮渲染与实时求值 scope） */
  variables?: VariableItem[];
  /** 操作模式：'variable'（默认） | 'variableExpre' | 'default' */
  operatorMode?: OperatorMode;
  /** 组件初始化完成回调（同时会派发 expression-inited 事件） */
  onInited?: (detail: ExpressionInitedDetail) => void;
  /** 表达式变化回调（同时会派发 expression-changed 事件） */
  onExpressionChange?: (detail: ExpressionChangeDetail) => void;
  /** 常量列表变化回调（同时会派发 variableList-changed 事件） */
  onVariableListChange?: (detail: VariableListChangeDetail) => void;
}
