/**
 * ExpressionVisualizer 核心组件类（纯 TypeScript + 标准 DOM 实现）
 *
 * 与原 expression-visualizer-web-component 的对应关系：
 * - 完整兼容所有配置项（theme / locale / hiddenExpression(含旧小写 hiddenexpression) /
 *   hiddenConstant / constantList / expression / operators / funcs / variables / operatorMode）
 * - 完整兼容旧版三大自定义事件（expression-inited / expression-changed / variableList-changed），
 *   同时提供 TypeScript 回调函数（onInited / onExpressionChange / onVariableListChange）
 * - 去除 LitElement 与 Shadow DOM 隔离，所有节点挂载在普通 DOM 容器中，样式可直接通过 CSS 变量定制
 * - 新增实用体验：工具栏直拖入槽、已有块替换保留、拖出画布拆分、一键 and/or 合并、双击改常数、⌘Z 撤销
 */
import { getLocaleDict } from './locales';
import {
  ARITH_OPS,
  CMP_OPS,
  FUNC_SET,
  LOGIC_OPS,
  OPERATOR_MAP,
  createConstantNode,
  createFunctionNode,
  createOperatorNode,
  createSymbolNode,
  createUnknownNode,
  evaluateBlock,
  expressionToBlocks,
  formatConstantDisplay,
  parseConstantInput,
} from './math-engine';
import { escapeHtml, highlightExpression, renderBlockTree } from './tree-renderer';
import type {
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
} from './types';

/** 默认支持的 14 个运算符（与原组件默认 operators 保持一致） */
const DEFAULT_OPERATORS: OperatorItem[] = [
  { name: '+' }, { name: '-' }, { name: '*' }, { name: '/' },
  { name: '>' }, { name: '<' }, { name: '>=' }, { name: '<=' }, { name: '==' }, { name: '!=' },
  { name: 'and' }, { name: 'or' }, { name: 'xor' }, { name: 'not' },
];

/** 默认支持的 5 个自定义函数（与原组件默认 funcs 保持一致） */
const DEFAULT_FUNCS: FuncItem[] = [
  { name: 'equalText' },
  { name: 'belong' },
  { name: 'inrange' },
  { name: 'not belong' },
  { name: 'not inrange' },
];

/** 从工具栏直接拖拽时的临时载荷 */
interface PaletteDragPayload {
  kind: 'op' | 'fn' | 'var' | 'const';
  name?: string;
  value?: ConstantValue;
}

/** 深拷贝工具，用于拖拽修改树结构与撤销历史快照 */
function deepClone<T>(data: T): T {
  return JSON.parse(JSON.stringify(data)) as T;
}

export class ExpressionVisualizer {
  /** 外部宿主挂载容器 */
  private container: HTMLElement;
  /** 组件根节点（.ev-root） */
  private rootEl: HTMLDivElement;

  /* ---- 组件配置状态 ---- */
  private theme: ThemeMode = 'light';
  private locale: LocaleCode = 'zh-Hans';
  private hiddenExpression = true;
  private hiddenConstant = false;
  private operatorMode: OperatorMode = 'variable';
  private operators: OperatorItem[] = [...DEFAULT_OPERATORS];
  private funcs: FuncItem[] = [...DEFAULT_FUNCS];
  private variables: VariableItem[] = [];
  private constantList: ConstantValue[] = [];
  private onInited?: (detail: ExpressionInitedDetail) => void;
  private onExpressionChange?: (detail: ExpressionChangeDetail) => void;
  private onVariableListChange?: (detail: { constantList: ConstantValue[] }) => void;

  /* ---- 运行时状态 ---- */
  /** 当前画布中的顶级表达式块列表（仅当长度为 1 且无空插槽时生成有效表达式） */
  private blocks: MathBlockNode[] = [];
  /** 撤销历史栈（最多保留最近 30 步） */
  private history: MathBlockNode[][] = [];
  /** 当前序列化后的表达式字符串 */
  private _expression = '';
  /** 当前实时求值结果 */
  private result: unknown = '';
  /** 当前解析或计算错误提示 */
  private errMsg = '';
  /** 画布内正在拖拽的节点 uuid */
  private draggingId: string | null = null;
  /** 从工具栏直接拖出的载荷 */
  private draggingPalette: PaletteDragPayload | null = null;
  /** 正在双击行内编辑的常数节点 uuid */
  private editingConstId: string | null = null;
  /** 中文输入法组合态标记，防止拼音选词回车误触发新增常数 */
  private isComposing = false;

  /* ---- 核心 DOM 引用 ---- */
  private topExprRow!: HTMLDivElement;
  private topExprFormula!: HTMLDivElement;
  private topExprRes!: HTMLSpanElement;
  private opBar!: HTMLDivElement;
  private varBar!: HTMLDivElement;
  private constRow!: HTMLDivElement;
  private constBar!: HTMLDivElement;
  private canvasEl!: HTMLDivElement;
  private footerFormula!: HTMLDivElement;
  private footerBadge!: HTMLSpanElement;
  private btnUndo!: HTMLButtonElement;
  private btnClear!: HTMLButtonElement;
  private btnCopy!: HTMLButtonElement;

  /** 全局快捷键监听器引用（用于 destroy 时解绑） */
  private boundKeydown: (e: KeyboardEvent) => void;

  constructor(container: HTMLElement, options: ExpressionVisualizerOptions = {}) {
    this.container = container;
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'ev-root';

    this.mountSkeleton();
    this.bindEvents();

    this.boundKeydown = this.handleGlobalKeydown.bind(this);
    document.addEventListener('keydown', this.boundKeydown);

    this.setOptions(options, true);

    // 兼容原组件异步加载 mathjs 后的 expression-inited 事件（微任务派发确保调用方已绑定监听）
    queueMicrotask(() => {
      const detail: ExpressionInitedDetail = { hasMath: true };
      this.onInited?.(detail);
      this.container.dispatchEvent(
        new CustomEvent('expression-inited', { detail, bubbles: true, composed: true })
      );
    });
  }

  /* ============ 兼容旧版属性赋值风格的 Getter / Setter ============ */

  /** 获取当前表达式字符串 */
  public get expression(): string {
    return this._expression;
  }

  /** 兼容旧版 `el.expression = '...'` 直接赋值方式 */
  public set expression(value: string) {
    this.setExpression(value, false);
  }

  /**
   * 批量或局部更新组件配置项
   * - 同时兼容旧版小写属性 `hiddenexpression` 与驼峰 `hiddenExpression`
   * - 传入与当前相同的 `expression` 时自动跳过，防止宿主双向绑定引起死循环
   */
  public setOptions(options: Partial<ExpressionVisualizerOptions>, isInit = false): void {
    if (options.theme !== undefined) this.theme = options.theme;
    if (options.locale !== undefined) this.locale = options.locale;

    // 兼容原组件小写属性 hiddenexpression
    if (options.hiddenExpression !== undefined) {
      this.hiddenExpression = options.hiddenExpression;
    } else if (options.hiddenexpression !== undefined) {
      this.hiddenExpression = options.hiddenexpression;
    }

    if (options.hiddenConstant !== undefined) this.hiddenConstant = options.hiddenConstant;
    if (options.operatorMode !== undefined) this.operatorMode = options.operatorMode;
    if (options.operators !== undefined) this.operators = [...options.operators];
    if (options.funcs !== undefined) this.funcs = [...options.funcs];
    if (options.constantList !== undefined) this.constantList = [...options.constantList];
    if (options.onInited !== undefined) this.onInited = options.onInited;
    if (options.onExpressionChange !== undefined) this.onExpressionChange = options.onExpressionChange;
    if (options.onVariableListChange !== undefined) this.onVariableListChange = options.onVariableListChange;

    // 同步变量列表并将变量测试值并入常量列表（对齐原组件 willUpdate 行为）
    if (options.variables !== undefined) {
      this.variables = deepClone(options.variables);
      for (const v of this.variables) {
        if (!this.constantList.includes(v.test)) {
          this.constantList.push(v.test);
        }
      }
      this.emitVariableListChanged();
    }

    if (options.expression !== undefined) {
      this.setExpression(options.expression, !isInit);
    } else {
      this.recalculate(false);
      this.render();
    }
  }

  /**
   * 传入表达式字符串并解析为可视化积木块（兼容原组件 _setExpression）
   * - 当传入空字符串 '' 时清空画布
   * - 当传入内容与当前已渲染表达式完全一致时直接返回（防止父组件监听 expression-changed 回写导致死循环）
   */
  public setExpression(expr: string, recordHistory = true): void {
    const nextExpr = expr ?? '';
    if (this._expression === nextExpr && (nextExpr !== '' || this.blocks.length === 0)) {
      return;
    }

    if (recordHistory && this.blocks.length > 0) {
      this.pushHistory();
    }

    if (!nextExpr.trim()) {
      this.blocks = [];
      this._expression = '';
      this.result = '';
      this.errMsg = '';
      this.recalculate(false);
      this.render();
      return;
    }

    try {
      this.blocks = expressionToBlocks(nextExpr);
      this.errMsg = '';
    } catch (err) {
      this.errMsg = err instanceof Error ? err.message : String(err);
    }

    // 外部主动回填表达式时同步更新计算结果（避免无意义地再次触发回环事件，仅在错误或用户编辑时上报）
    this.recalculate(false);
    this.render();
  }

  /** 获取当前完整快照（便于表单提交时同步读取） */
  public getState(): {
    expression: string;
    result: unknown;
    errMsg: string;
    blocks: MathBlockNode[];
  } {
    return {
      expression: this._expression,
      result: this.result,
      errMsg: this.errMsg,
      blocks: deepClone(this.blocks),
    };
  }

  /** 撤销最近一次画布编辑 */
  public undo(): void {
    if (!this.history.length) return;
    this.blocks = this.history.pop()!;
    this.recalculate(true);
    this.render();
  }

  /** 清空画布中的所有表达式块 */
  public clear(): void {
    if (!this.blocks.length) return;
    this.pushHistory();
    this.blocks = [];
    this.recalculate(true);
    this.render();
  }

  /** 销毁组件实例并清理全局事件监听（在 Vue onUnmounted / React useEffect cleanup 中调用） */
  public destroy(): void {
    document.removeEventListener('keydown', this.boundKeydown);
    this.rootEl.remove();
  }

  /* ============ DOM 骨架挂载与事件委托 ============ */

  /** 挂载静态三段式骨架（可选顶部预览 + 工具栏 + 画布 + 底部状态栏） */
  private mountSkeleton(): void {
    this.rootEl.innerHTML = `
      <div class="ev-top-expr" data-ref="topExprRow" hidden>
        <span class="ev-lbl" data-ref="topExprLbl"></span>
        <div class="ev-formula" data-ref="topExprFormula"></div>
        <span class="ev-res-badge ok" data-ref="topExprRes"></span>
      </div>
      <div class="ev-header" data-ref="header">
        <div class="ev-row">
          <span class="ev-lbl" data-ref="toolbarLbl"></span>
          <div class="ev-chips" data-ref="opBar"></div>
          <div class="ev-tools-right">
            <button type="button" class="ev-ico-btn" data-ref="btnUndo" disabled>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>
            </button>
            <button type="button" class="ev-ico-btn danger" data-ref="btnClear">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>
        <div class="ev-row">
          <span class="ev-lbl" data-ref="attrLbl"></span>
          <div class="ev-chips" data-ref="varBar"></div>
        </div>
        <div class="ev-row" data-ref="constRow" hidden>
          <span class="ev-lbl" data-ref="constLbl"></span>
          <div class="ev-chips" data-ref="constBar"></div>
        </div>
      </div>
      <div class="ev-canvas" data-ref="canvas"></div>
      <div class="ev-footer">
        <span class="ev-footer-lbl" data-ref="footerLbl"></span>
        <div class="ev-formula" data-ref="footerFormula"></div>
        <span class="ev-res-badge ok" data-ref="footerBadge"></span>
        <button type="button" class="ev-ico-btn" data-ref="btnCopy">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        </button>
        <span class="ev-hint-txt" data-ref="footerHint"></span>
      </div>
    `;

    this.container.innerHTML = '';
    this.container.appendChild(this.rootEl);

    const q = <T extends HTMLElement>(ref: string) =>
      this.rootEl.querySelector(`[data-ref="${ref}"]`) as T;

    this.topExprRow = q('topExprRow');
    this.topExprFormula = q('topExprFormula');
    this.topExprRes = q('topExprRes');
    this.opBar = q('opBar');
    this.varBar = q('varBar');
    this.constRow = q('constRow');
    this.constBar = q('constBar');
    this.canvasEl = q('canvas');
    this.footerFormula = q('footerFormula');
    this.footerBadge = q('footerBadge');
    this.btnUndo = q('btnUndo');
    this.btnClear = q('btnClear');
    this.btnCopy = q('btnCopy');
  }

  /** 绑定工具栏与画布的点击、输入、拖拽事件（统一事件委托，重渲染画布无需反复解绑） */
  private bindEvents(): void {
    const headerEl = this.rootEl.querySelector('[data-ref="header"]') as HTMLElement;

    // 快捷按钮：撤销 / 清空 / 复制
    this.btnUndo.addEventListener('click', () => this.undo());
    this.btnClear.addEventListener('click', () => this.clear());
    this.btnCopy.addEventListener('click', () => {
      if (!this._expression) return;
      navigator.clipboard?.writeText(this._expression);
      this.btnCopy.classList.add('copied');
      setTimeout(() => this.btnCopy.classList.remove('copied'), 1000);
    });

    // 中文输入法组合态监听，避免拼音输入回车误提交
    headerEl.addEventListener('compositionstart', e => {
      if ((e.target as HTMLElement).classList.contains('ev-const-input')) this.isComposing = true;
    });
    headerEl.addEventListener('compositionend', e => {
      if ((e.target as HTMLElement).classList.contains('ev-const-input')) this.isComposing = false;
    });

    // 工具栏点击：添加常数 / 运算符 / 函数 / 属性到画布顶部
    headerEl.addEventListener('click', e => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-act="addConst"]')) {
        this.addConstantFromInput();
        return;
      }
      const btn = target.closest<HTMLElement>('[data-pk]');
      if (!btn) return;
      const block = this.buildBlockFromPalette(this.readPalettePayload(btn));
      if (!block) return;
      this.pushHistory();
      this.blocks.unshift(block);
      this.recalculate(true);
      this.render();
    });

    // 常数输入框回车新增
    headerEl.addEventListener('keydown', e => {
      const target = e.target as HTMLElement;
      if (target.classList.contains('ev-const-input') && e.key === 'Enter' && !this.isComposing) {
        e.preventDefault();
        this.addConstantFromInput();
      }
    });

    // 工具栏拖拽开始：支持直接将运算符或属性拖入画布中的空插槽
    headerEl.addEventListener('dragstart', e => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-pk]');
      if (!btn || !e.dataTransfer) return;
      this.draggingId = null;
      this.draggingPalette = this.readPalettePayload(btn);
      e.dataTransfer.setData('text/plain', 'palette');
      e.dataTransfer.effectAllowed = 'copyMove';
    });
    headerEl.addEventListener('dragend', () => {
      this.draggingPalette = null;
      this.clearDragHighlights();
    });

    // 画布点击：删除顶级块 / 一键合并所有独立块
    this.canvasEl.addEventListener('click', e => {
      const target = e.target as HTMLElement;
      const delBtn = target.closest<HTMLElement>('[data-del]');
      if (delBtn) {
        const idx = Number(delBtn.dataset.del);
        this.pushHistory();
        this.blocks.splice(idx, 1);
        this.recalculate(true);
        this.render();
        return;
      }
      const wrapBtn = target.closest<HTMLElement>('[data-wrap]');
      if (wrapBtn && this.blocks.length >= 2) {
        const op = wrapBtn.dataset.wrap ?? 'and';
        this.pushHistory();
        let acc = this.blocks[0];
        for (let i = 1; i < this.blocks.length; i += 1) {
          acc = createOperatorNode(op, acc, this.blocks[i]);
        }
        this.blocks = [acc];
        this.recalculate(true);
        this.render();
      }
    });

    // 双击常数节点进入行内编辑（仅 default 模式）
    this.canvasEl.addEventListener('dblclick', e => {
      const leaf = (e.target as HTMLElement).closest<HTMLElement>('.ev-leaf.const.editable');
      if (!leaf?.dataset.nodeId) return;
      this.editingConstId = leaf.dataset.nodeId;
      this.renderCanvas();
    });

    this.canvasEl.addEventListener('keydown', e => {
      const target = e.target as HTMLInputElement;
      if (!target.classList.contains('ev-inline-inp')) return;
      if (e.key === 'Enter') this.commitInlineEdit(target);
      else if (e.key === 'Escape') {
        this.editingConstId = null;
        this.renderCanvas();
      }
    });
    this.canvasEl.addEventListener('focusout', e => {
      const target = e.target as HTMLInputElement;
      if (target.classList.contains('ev-inline-inp')) this.commitInlineEdit(target);
    });

    // 画布内拖拽开始（stopPropagation 确保嵌套子块被拖时不会误触发外层父块）
    this.canvasEl.addEventListener('dragstart', e => {
      const blk = (e.target as HTMLElement).closest<HTMLElement>('[data-node-id]');
      if (!blk || blk.getAttribute('draggable') !== 'true' || !e.dataTransfer) return;
      e.stopPropagation();
      this.draggingPalette = null;
      this.draggingId = blk.dataset.nodeId ?? null;
      e.dataTransfer.setData('text/plain', this.draggingId ?? '');
      e.dataTransfer.effectAllowed = 'move';
      requestAnimationFrame(() => blk.classList.add('dragging'));
    });

    this.canvasEl.addEventListener('dragend', () => {
      this.draggingId = null;
      this.clearDragHighlights();
    });

    // 画布内拖拽悬停：智能识别「空插槽 / 可替换子节点 / 空白处拆分」三种投放目标
    this.canvasEl.addEventListener('dragover', e => {
      e.preventDefault();
      const target = e.target as HTMLElement;
      const slot = target.closest<HTMLElement>('[data-slot-id]');
      const rep = !slot ? target.closest<HTMLElement>('[data-node-id][data-rep="1"]') : null;

      this.canvasEl.querySelectorAll('.drag-over').forEach(el => {
        if (el !== slot) el.classList.remove('drag-over');
      });
      this.canvasEl.querySelectorAll('.drop-replace').forEach(el => {
        if (el !== rep) el.classList.remove('drop-replace');
      });

      if (slot) {
        slot.classList.add('drag-over');
        this.canvasEl.classList.remove('canvas-drop-active');
      } else if (rep && rep.dataset.nodeId !== this.draggingId) {
        rep.classList.add('drop-replace');
        this.canvasEl.classList.remove('canvas-drop-active');
      } else {
        const isNested =
          this.draggingId !== null &&
          this.findNodeAndParent(this.blocks, this.draggingId).parent !== null;
        this.canvasEl.classList.toggle(
          'canvas-drop-active',
          Boolean(isNested || this.draggingPalette)
        );
      }
    });

    this.canvasEl.addEventListener('dragleave', e => {
      if (!this.canvasEl.contains(e.relatedTarget as Node | null)) {
        this.canvasEl.classList.remove('canvas-drop-active');
      }
    });

    // 画布投放：执行组合、替换或拆分
    this.canvasEl.addEventListener('drop', e => {
      e.preventDefault();
      const target = e.target as HTMLElement;
      const slot = target.closest<HTMLElement>('[data-slot-id]');
      const rep = !slot ? target.closest<HTMLElement>('[data-node-id][data-rep="1"]') : null;
      this.clearDragHighlights();

      if (slot?.dataset.slotId) {
        this.dropOnTarget(slot.dataset.slotId);
      } else if (rep?.dataset.nodeId && rep.dataset.nodeId !== this.draggingId) {
        this.dropOnTarget(rep.dataset.nodeId);
      } else {
        this.dropOnCanvas();
      }
    });
  }

  /** 全局快捷键：Ctrl/⌘ + Z 撤销 */
  private handleGlobalKeydown(e: KeyboardEvent): void {
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      if (this.history.length > 0) {
        e.preventDefault();
        this.undo();
      }
    }
  }

  /* ============ 内部树操作与拖拽核心逻辑 ============ */

  /** 保存当前画布快照到撤销栈 */
  private pushHistory(): void {
    this.history.push(deepClone(this.blocks));
    if (this.history.length > 30) this.history.shift();
  }

  /** 从工具栏按钮的 data-* 属性读取拖拽/点击载荷 */
  private readPalettePayload(el: HTMLElement): PaletteDragPayload {
    return {
      kind: el.dataset.pk as PaletteDragPayload['kind'],
      name: el.dataset.pn,
      value: el.dataset.pv ? (JSON.parse(el.dataset.pv) as ConstantValue) : undefined,
    };
  }

  /**
   * 按当前 operatorMode 将变量配置转换为对应的积木块（对齐原组件 _addSymbolNodeIsMode）
   * - default: 单个 SymbolNode
   * - variable: 完整条件块（变量 op 测试值，或函数块）
   * - variableExpre: 当 variable.isExpression 为 true 时生成「变量 op 另一变量」
   */
  private buildVariableBlock(variable: VariableItem): MathBlockNode {
    if (this.operatorMode === 'default') {
      return createSymbolNode(variable.name);
    }
    if (variable.isFn) {
      return createFunctionNode(
        variable.isFn,
        createSymbolNode(variable.name),
        createConstantNode(variable.test)
      );
    }
    if (this.operatorMode === 'variableExpre' && variable.isExpression && variable.varib) {
      return createOperatorNode(
        variable.op ?? '==',
        createSymbolNode(variable.name),
        createSymbolNode(variable.varib)
      );
    }
    return createOperatorNode(
      variable.op ?? '==',
      createSymbolNode(variable.name),
      createConstantNode(variable.test)
    );
  }

  /** 将工具栏载荷实例化为 MathBlockNode */
  private buildBlockFromPalette(payload: PaletteDragPayload): MathBlockNode | null {
    if (payload.kind === 'op' && payload.name) return createOperatorNode(payload.name);
    if (payload.kind === 'fn' && payload.name) return createFunctionNode(payload.name);
    if (payload.kind === 'const' && payload.value !== undefined) {
      return createConstantNode(payload.value);
    }
    if (payload.kind === 'var' && payload.name) {
      const found = this.variables.find(v => v.name === payload.name);
      return found ? this.buildVariableBlock(found) : createSymbolNode(payload.name);
    }
    return null;
  }

  /** 读取输入框新增常数并同步到常量列表 */
  private addConstantFromInput(): void {
    const inp = this.rootEl.querySelector<HTMLInputElement>('.ev-const-input');
    if (!inp || !inp.value.trim()) return;
    const val = parseConstantInput(inp.value);
    if (!this.constantList.includes(val)) {
      this.constantList.push(val);
      this.emitVariableListChanged();
    }
    this.pushHistory();
    this.blocks.unshift(createConstantNode(val));
    inp.value = '';
    this.recalculate(true);
    this.render();
  }

  /** 提交行内常数修改 */
  private commitInlineEdit(inp: HTMLInputElement): void {
    const id = inp.dataset.editId;
    const raw = inp.value.trim();
    this.editingConstId = null;
    if (id && raw !== '') {
      const { node } = this.findNodeAndParent(this.blocks, id);
      if (node) {
        this.pushHistory();
        node.value = parseConstantInput(raw);
        this.recalculate(true);
      }
    }
    this.render();
  }

  /** 深度优先查找指定 uuid 节点及其父节点和下标 */
  private findNodeAndParent(
    blocks: MathBlockNode[],
    id: string,
    parent: MathBlockNode | null = null
  ): { node: MathBlockNode | null; parent: MathBlockNode | null; index: number } {
    for (let i = 0; i < blocks.length; i += 1) {
      const blk = blocks[i];
      if (blk.uuid === id) return { node: blk, parent, index: i };
      if (blk.args?.length) {
        const res = this.findNodeAndParent(blk.args, id, blk);
        if (res.node) return res;
      }
    }
    return { node: null, parent: null, index: -1 };
  }

  /** 检测 root 子树中是否包含 targetId，防止父节点被拖入自身形成循环引用 */
  private containsNode(root: MathBlockNode, targetId: string): boolean {
    if (root.uuid === targetId) return true;
    return root.args ? root.args.some(a => this.containsNode(a, targetId)) : false;
  }

  /** 统计画布中尚未填充的空插槽总数 */
  private countUnknownSlots(): number {
    let count = 0;
    const walk = (n: MathBlockNode) => {
      if (n.isUnknown) {
        count += 1;
        return;
      }
      n.args?.forEach(walk);
    };
    this.blocks.forEach(walk);
    return count;
  }

  /**
   * 投放到目标插槽或已有子节点上：
   * - 若目标为空插槽，直接填入
   * - 若目标为已有非空子节点，替换之并将被替换的旧节点弹出到画布保留（防止数据丢失）
   */
  private dropOnTarget(targetId: string): void {
    // 场景 1：从工具栏直接拖入插槽
    if (this.draggingPalette) {
      const newBlock = this.buildBlockFromPalette(this.draggingPalette);
      this.draggingPalette = null;
      if (!newBlock) return;
      this.pushHistory();
      const { node: tNode, parent: tParent, index: tIdx } = this.findNodeAndParent(
        this.blocks,
        targetId
      );
      if (!tNode || !tParent?.args) return;
      const prev = tParent.args[tIdx];
      newBlock.index = tIdx;
      newBlock.path = `args[${tIdx}]`;
      tParent.args.splice(tIdx, 1, newBlock);
      if (prev && !prev.isUnknown) {
        delete prev.index;
        delete prev.path;
        this.blocks.push(prev);
      }
      this.recalculate(true);
      this.render();
      return;
    }

    // 场景 2：画布内节点互相拖拽组合
    const sourceId = this.draggingId;
    this.draggingId = null;
    if (!sourceId || sourceId === targetId) return;

    // 拦截父节点拖入自身后代
    const { node: srcCheck } = this.findNodeAndParent(this.blocks, sourceId);
    if (!srcCheck || this.containsNode(srcCheck, targetId)) return;

    this.pushHistory();
    const cloned = deepClone(this.blocks);
    const { node: sNode, parent: sParent, index: sIdx } = this.findNodeAndParent(cloned, sourceId);
    const { node: tNode, parent: tParent, index: tIdx } = this.findNodeAndParent(cloned, targetId);
    if (!sNode || !tNode || !tParent?.args) return;

    const replaced = !tNode.isUnknown ? deepClone(tNode) : null;

    // 源节点原位置置为空插槽（若原为顶级块则从顶级列表移除）
    if (sParent?.args) {
      sParent.args.splice(sIdx, 1, createUnknownNode(sIdx));
    } else {
      const rootIdx = cloned.findIndex(b => b.uuid === sNode.uuid);
      if (rootIdx !== -1) cloned.splice(rootIdx, 1);
    }

    // 写入目标位置
    sNode.index = tIdx;
    sNode.path = `args[${tIdx}]`;
    tParent.args.splice(tIdx, 1, sNode);

    // 若目标原有内容，弹出到画布末尾保留
    if (replaced) {
      delete replaced.index;
      delete replaced.path;
      cloned.push(replaced);
    }

    this.blocks = cloned;
    this.recalculate(true);
    this.render();
  }

  /**
   * 投放到画布空白处：
   * - 工具栏拖入 → 直接作为新顶级块添加
   * - 嵌套子块拖出 → 从父节点拆离为独立顶级块，父节点原位置保留为空插槽
   */
  private dropOnCanvas(): void {
    if (this.draggingPalette) {
      const newBlock = this.buildBlockFromPalette(this.draggingPalette);
      this.draggingPalette = null;
      if (newBlock) {
        this.pushHistory();
        this.blocks.unshift(newBlock);
        this.recalculate(true);
        this.render();
      }
      return;
    }

    const sourceId = this.draggingId;
    this.draggingId = null;
    if (!sourceId) return;

    const cloned = deepClone(this.blocks);
    const { node, parent, index } = this.findNodeAndParent(cloned, sourceId);
    if (!node || !parent?.args) return; // 已经是顶级块则无需拆分

    this.pushHistory();
    parent.args.splice(index, 1, createUnknownNode(index));
    delete node.index;
    delete node.path;
    cloned.push(node);

    this.blocks = cloned;
    this.recalculate(true);
    this.render();
  }

  /** 清理所有拖拽过程中的高亮样式类 */
  private clearDragHighlights(): void {
    this.canvasEl.classList.remove('canvas-drop-active');
    this.canvasEl
      .querySelectorAll('.drag-over, .drop-replace, .dragging')
      .forEach(el => el.classList.remove('drag-over', 'drop-replace', 'dragging'));
  }

  /* ============ 表达式重算与事件派发 ============ */

  /** 重新序列化当前树并计算结果；emit 为 true 时通知外部回调与 CustomEvent */
  private recalculate(emit: boolean): void {
    if (this.blocks.length !== 1 || this.countUnknownSlots() > 0) {
      this._expression = '';
      this.result = '';
      this.errMsg = '';
    } else {
      const evalRes = evaluateBlock(this.blocks[0], this.variables);
      this._expression = evalRes.expression;
      this.result = evalRes.result;
      this.errMsg = evalRes.errMsg;
    }

    if (emit) {
      const detail: ExpressionChangeDetail = {
        expression: this._expression,
        result: this.result,
        errMsg: this.errMsg,
      };
      this.onExpressionChange?.(detail);
      this.container.dispatchEvent(
        new CustomEvent('expression-changed', { detail, bubbles: true, composed: true })
      );
    }
  }

  /** 派发常量列表变更通知（对齐原组件 variableList-changed 事件） */
  private emitVariableListChanged(): void {
    const detail = { constantList: [...this.constantList] };
    this.onVariableListChange?.(detail);
    this.container.dispatchEvent(
      new CustomEvent('variableList-changed', { detail, bubbles: true, composed: true })
    );
  }

  /* ============ 视图渲染 ============ */

  /** 全量刷新界面（文本、主题、工具栏、画布与状态栏） */
  private render(): void {
    const dict = getLocaleDict(this.locale);
    this.rootEl.classList.toggle('ev-dark', this.theme === 'dark');

    const setText = (ref: string, text: string) => {
      const el = this.rootEl.querySelector(`[data-ref="${ref}"]`);
      if (el) el.textContent = text;
    };

    setText('topExprLbl', `${dict.expression}:`);
    setText('toolbarLbl', `${dict.toolbar}:`);
    setText('attrLbl', `${dict.attributeList}:`);
    setText('constLbl', `${dict.constantsList}:`);
    setText('footerLbl', `${dict.expression}:`);
    setText('footerHint', dict.footerHint);

    this.btnUndo.title = dict.undo;
    this.btnUndo.disabled = this.history.length === 0;
    this.btnClear.title = dict.clear;
    this.btnCopy.title = dict.copy;

    this.renderToolbar();
    this.renderCanvas();
    this.renderStatusBars();
  }

  /** 渲染工具栏（运算符、函数、属性列表与常量列表） */
  private renderToolbar(): void {
    const dict = getLocaleDict(this.locale);
    const isVariableMode = this.operatorMode === 'variable';
    const validOps = this.operators
      .map(o => o.name)
      .filter(name => OPERATOR_MAP.has(name))
      .filter(name => (isVariableMode ? LOGIC_OPS.has(name) : true));

    let opHtml = '';
    if (!this.hiddenConstant && !isVariableMode) {
      opHtml += `<input class="ev-const-input" type="text" placeholder="${escapeHtml(dict.enterConstant)}" />`;
      opHtml += `<button type="button" class="ev-const-add" data-act="addConst">${escapeHtml(dict.addConstant)}</button>`;
      opHtml += `<span class="ev-sep"></span>`;
    }

    for (const op of validOps) {
      const cls = LOGIC_OPS.has(op)
        ? 'logic'
        : ARITH_OPS.has(op)
          ? 'arith'
          : CMP_OPS.has(op)
            ? 'cmp'
            : 'logic';
      opHtml += `<button type="button" class="ev-btn ${cls}" draggable="true" data-pk="op" data-pn="${escapeHtml(op)}">${escapeHtml(op)}</button>`;
    }

    if (!isVariableMode) {
      const validFuncs = this.funcs.map(f => f.name).filter(name => FUNC_SET.has(name));
      for (const fn of validFuncs) {
        const label = dict.funcs[fn] ?? fn;
        opHtml += `<button type="button" class="ev-btn fn" draggable="true" data-pk="fn" data-pn="${escapeHtml(fn)}">${escapeHtml(label)}</button>`;
      }
    }
    this.opBar.innerHTML = opHtml;

    // 过滤掉 isHidden 为 true 的隐藏参考变量
    const visibleVars = this.variables.filter(v => !v.isHidden);
    this.varBar.innerHTML = visibleVars
      .map(v => {
        let label = v.name;
        if (this.operatorMode === 'variableExpre') {
          label = v.isFn
            ? `${dict.funcs[v.isFn] ?? v.isFn}(${v.name})`
            : `${v.name} ${v.op ?? '=='} ${v.isExpression ? v.varib : v.test}`;
        } else if (this.operatorMode === 'variable') {
          label = v.isFn
            ? `${dict.funcs[v.isFn] ?? v.isFn}(${v.name})`
            : `${v.name} ${v.op ?? '=='} ${v.test}`;
        }
        return `<button type="button" class="ev-btn var" draggable="true" data-pk="var" data-pn="${escapeHtml(v.name)}">${escapeHtml(label)}</button>`;
      })
      .join('');

    this.constRow.hidden = this.operatorMode !== 'default';
    this.constBar.innerHTML = this.constantList
      .map(
        c =>
          `<button type="button" class="ev-btn var" draggable="true" data-pk="const" data-pv="${escapeHtml(JSON.stringify(c))}">${escapeHtml(formatConstantDisplay(c))}</button>`
      )
      .join('');
  }

  /** 渲染画布中的表达式积木与快捷合并提示条 */
  private renderCanvas(): void {
    const dict = getLocaleDict(this.locale);
    if (!this.blocks.length) {
      this.canvasEl.innerHTML = `<div class="ev-canvas-empty">${escapeHtml(dict.emptyCanvasHint)}</div>`;
      return;
    }

    const ctx = {
      operatorMode: this.operatorMode,
      dict,
      editingConstId: this.editingConstId,
    };

    const rowsHtml = this.blocks
      .map(
        (blk, i) => `
      <div class="ev-root-row">
        ${renderBlockTree(blk, ctx, 0)}
        <button type="button" class="ev-del-btn" data-del="${i}">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          ${escapeHtml(dict.delete)}
        </button>
      </div>`
      )
      .join('');

    const assistHtml = `
      <div class="ev-canvas-assist">
        ${
          this.blocks.length >= 2
            ? `<button type="button" class="ev-assist-pill" data-wrap="and">${escapeHtml(dict.mergeWithAnd)}</button>
               <button type="button" class="ev-assist-pill" data-wrap="or">${escapeHtml(dict.mergeWithOr)}</button>`
            : ''
        }
        <span class="ev-detach-tip">${escapeHtml(dict.detachHint)}</span>
      </div>
    `;

    this.canvasEl.innerHTML = rowsHtml + assistHtml;

    if (this.editingConstId) {
      const inp = this.canvasEl.querySelector<HTMLInputElement>('.ev-inline-inp');
      if (inp) {
        inp.focus();
        inp.select();
      }
    }
  }

  /** 渲染顶部（可选）与底部的实时表达式及求值状态徽标 */
  private renderStatusBars(): void {
    const dict = getLocaleDict(this.locale);
    const slots = this.countUnknownSlots();

    let state: 'ok' | 'warn' | 'err' = 'ok';
    let text = '';
    let badge = '';

    if (this.blocks.length === 0) {
      state = 'warn';
      text = dict.statusEmpty;
      badge = dict.badgeEmpty;
    } else if (this.blocks.length > 1) {
      state = 'warn';
      text = dict.statusMerge(this.blocks.length);
      badge = dict.badgeMerge;
    } else if (slots > 0) {
      state = 'warn';
      text = dict.statusSlots(slots);
      badge = dict.badgeSlots;
    } else if (this.errMsg) {
      state = 'err';
      text = this.errMsg;
      badge = dict.badgeError;
    } else {
      state = 'ok';
      badge = `= ${String(this.result)}`;
    }

    const formulaHtml = this._expression
      ? highlightExpression(this._expression)
      : escapeHtml(text);
    const badgeHtml = `<i class="ev-res-dot"></i><span>${escapeHtml(badge)}</span>`;

    this.footerFormula.className = this._expression ? 'ev-formula' : 'ev-formula muted';
    this.footerFormula.innerHTML = formulaHtml;
    this.footerBadge.className = `ev-res-badge ${state}`;
    this.footerBadge.innerHTML = badgeHtml;

    this.topExprRow.hidden = this.hiddenExpression;
    this.topExprFormula.className = this._expression ? 'ev-formula' : 'ev-formula muted';
    this.topExprFormula.innerHTML = formulaHtml;
    this.topExprRes.className = `ev-res-badge ${state}`;
    this.topExprRes.innerHTML = badgeHtml;
  }
}
