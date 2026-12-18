/**
 * 轻量多语言模块
 * 替代原项目 @lit/localize + xliff 的重型编译链路，直接使用纯 TS 字典映射，
 * 零构建额外步骤，新增语言只需在 LOCALE_MAP 中补充一项即可。
 */
import type { LocaleCode } from './types';

/** 界面文案字典结构 */
export interface LocaleDict {
  expression: string;
  toolbar: string;
  attributeList: string;
  constantsList: string;
  enterConstant: string;
  addConstant: string;
  delete: string;
  undo: string;
  clear: string;
  copy: string;
  copied: string;
  dropHere: string;
  emptyCanvasHint: string;
  mergeWithAnd: string;
  mergeWithOr: string;
  detachHint: string;
  footerHint: string;
  statusEmpty: string;
  statusMerge: (count: number) => string;
  statusSlots: (count: number) => string;
  badgeEmpty: string;
  badgeMerge: string;
  badgeSlots: string;
  badgeError: string;
  /** 自定义函数在工具栏和积木块中的展示名称 */
  funcs: Record<string, string>;
}

/** 简体中文文案 */
const zhHans: LocaleDict = {
  expression: '表达式',
  toolbar: '工具栏',
  attributeList: '属性列表',
  constantsList: '常量列表',
  enterConstant: '输入常数…',
  addConstant: '新增',
  delete: '删除',
  undo: '撤销 (⌘Z)',
  clear: '清空画布',
  copy: '复制表达式',
  copied: '已复制表达式',
  dropHere: '+ 拖入条件',
  emptyCanvasHint: '点击上方「属性列表」或「运算符」添加到此处，拖拽即可任意嵌套组合',
  mergeWithAnd: '一键用 and 合并',
  mergeWithOr: '一键用 or 合并',
  detachHint: '松开鼠标拆分为独立条件块',
  footerHint: '拖入虚线框组合 · 拖出拆分',
  statusEmpty: '点击上方属性或运算符开始配置',
  statusMerge: count => `当前有 ${count} 个独立块，请拖入同一表达式或一键合并`,
  statusSlots: count => `还有 ${count} 个空插槽待填充`,
  badgeEmpty: '空画布',
  badgeMerge: '待合并',
  badgeSlots: '待填充',
  badgeError: '错误',
  funcs: {
    equalText: '等于文本',
    belong: 'belong',
    'not belong': 'not belong',
    inrange: 'inrange',
    'not inrange': 'not inrange',
  },
};

/** 繁体中文（香港）文案（兼容原项目默认 locale: 'zh-Hant-HK'） */
const zhHantHK: LocaleDict = {
  expression: '表達式',
  toolbar: '工具欄',
  attributeList: '屬性列表',
  constantsList: '常量列表',
  enterConstant: '輸入常數…',
  addConstant: '新增',
  delete: '刪除',
  undo: '撤銷 (⌘Z)',
  clear: '清空畫布',
  copy: '複製表達式',
  copied: '已複製表達式',
  dropHere: '+ 拖入條件',
  emptyCanvasHint: '點擊上方「屬性列表」或「運算符」添加到此處，拖拽即可任意嵌套組合',
  mergeWithAnd: '一鍵用 and 合併',
  mergeWithOr: '一鍵用 or 合併',
  detachHint: '鬆開滑鼠拆分為獨立條件塊',
  footerHint: '拖入虛線框組合 · 拖出拆分',
  statusEmpty: '點擊上方屬性或運算符開始配置',
  statusMerge: count => `當前有 ${count} 個獨立塊，請拖入同一表達式或一鍵合併`,
  statusSlots: count => `還有 ${count} 個空插槽待填充`,
  badgeEmpty: '空畫布',
  badgeMerge: '待合併',
  badgeSlots: '待填充',
  badgeError: '錯誤',
  funcs: {
    equalText: '等於文本',
    belong: 'belong',
    'not belong': 'not belong',
    inrange: 'inrange',
    'not inrange': 'not inrange',
  },
};

/** 英文文案 */
const en: LocaleDict = {
  expression: 'Expression',
  toolbar: 'Toolbar',
  attributeList: 'Attributes',
  constantsList: 'Constants',
  enterConstant: 'Constant…',
  addConstant: 'Add',
  delete: 'Delete',
  undo: 'Undo (⌘Z)',
  clear: 'Clear canvas',
  copy: 'Copy expression',
  copied: 'Copied to clipboard',
  dropHere: '+ Drop here',
  emptyCanvasHint: 'Click or drag attributes and operators above to build nested expressions',
  mergeWithAnd: 'Merge with and',
  mergeWithOr: 'Merge with or',
  detachHint: 'Release to detach as standalone block',
  footerHint: 'Drop into slots to nest · Drop outside to detach',
  statusEmpty: 'Add attributes or operators above to start',
  statusMerge: count => `${count} standalone blocks — combine into one expression`,
  statusSlots: count => `${count} empty slot(s) remaining`,
  badgeEmpty: 'Empty',
  badgeMerge: 'Unmerged',
  badgeSlots: 'Incomplete',
  badgeError: 'Error',
  funcs: {
    equalText: 'equalText',
    belong: 'belong',
    'not belong': 'not belong',
    inrange: 'inrange',
    'not inrange': 'not inrange',
  },
};

const LOCALE_MAP: Record<LocaleCode, LocaleDict> = {
  'zh-Hans': zhHans,
  'zh-Hant-HK': zhHantHK,
  en,
};

/** 根据语言代码获取对应文案字典，未知语言自动回退到简体中文 */
export function getLocaleDict(locale: LocaleCode): LocaleDict {
  return LOCALE_MAP[locale] ?? zhHans;
}
