/**
 * P014 公式试车台 FormulaWitness — UI 层数值文本转换（T009）
 *
 * 职责：单元格值 ↔ 输入框文本的双向转换、TSV 解析/导出。
 * 纯函数，不依赖 DOM，可在 Node（Vitest）中直接测试。
 * 转换规则与冻结 Value 形状一致（types.ts）：
 * - 空白 null ↔ 空字符串
 * - 数字 ↔ 十进制文本（不接受 NaN/Infinity，落回字符串）
 * - 布尔 ↔ TRUE / FALSE（不区分大小写输入）
 * - 错误对象 ↔ 错误码文本（如 #DIV/0!）
 * - 其余一律为字符串
 */
import { ERROR_CODES, type Grid, type Value } from "../core/types.js";

/** 把一个单元格值渲染为输入框/表格中显示的文本。 */
export function formatValue(value: Value): string {
  if (value === null) {
    return "";
  }
  if (typeof value === "number") {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }
  if (typeof value === "string") {
    return value;
  }
  return value.error;
}

/**
 * 把输入框文本解析为单元格值（终审 R1 P1-3 修复）。
 *
 * 输入保真规则（与 Excel 的单元格语义一致）：
 * - 只有真正空的输入（""）才是空白 null；任何非空输入（含纯空格
 *   " "、带前后空格的 " A "）都是有值内容，绝不静默丢弃。
 * - 错误码 / TRUE / FALSE / 数字按去首尾空白后的文本判定（Excel 式
 *   宽容 coercion，如 " 60 " 仍为数字 60；"NaN"、"Infinity" 落回字符串）。
 * - 数字只接受十进制字面量（P2-7： "0x10"、"0b101" 不再被 Number()
 *   误判为数字；科学计数法 "1e3" 仍为数字 1000）。
 * - 其余一律为字符串：原样返回，不去首尾空白。
 *
 * 注意：空字符串 "" 在输入框中无法与空白 null 区分（与 Excel 单元格
 * 一致：空单元格即空白；要得到 "" 须用公式，如 =IF(A2=1,"x","")）。
 * compareValues() 严格区分 null 与 ""，见 compare.ts。
 */
export function parseCellValue(text: string): Value {
  if (text === "") {
    return null;
  }
  const trimmed = text.trim();
  if (
    (ERROR_CODES as readonly string[]).includes(trimmed.toUpperCase())
  ) {
    return { error: trimmed.toUpperCase() };
  }
  const upper = trimmed.toUpperCase();
  if (upper === "TRUE") {
    return true;
  }
  if (upper === "FALSE") {
    return false;
  }
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) {
    const asNumber = Number(trimmed);
    if (Number.isFinite(asNumber)) {
      return asNumber;
    }
  }
  return text;
}

/**
 * 把 TSV 文本解析为表格（Grid）。
 * - 行以 \n 分隔（兼容 \r\n），列以制表符分隔
 * - 末尾的空行忽略；行内空单元格解析为空白 null
 * - 行长不一时按最长行补 null，保证矩形（validateGrid 要求）
 * - 全空输入返回 1 行 1 列的空白表（后续由 validateGrid 判定）
 */
export function parseTsv(text: string): Grid {
  const lines = text.split(/\r?\n/);
  // 去掉末尾的空行（粘贴时常见的尾换行）。
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") {
    lines.pop();
  }
  if (lines.length === 0) {
    return [[null]];
  }
  const rows: Grid = lines.map((line) =>
    line.split("\t").map((cell) => parseCellValue(cell)),
  );
  const maxCols = Math.max(...rows.map((row) => row.length));
  for (const row of rows) {
    while (row.length < maxCols) {
      row.push(null);
    }
  }
  return rows;
}

/** 把表格渲染为 TSV 文本（与 parseTsv 互逆，字符串值原样输出）。 */
export function gridToTsv(grid: Grid): string {
  return grid.map((row) => row.map((cell) => formatValue(cell)).join("\t")).join("\n");
}
