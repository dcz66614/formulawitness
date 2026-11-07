/**
 * P014 公式试车台 FormulaWitness — HyperFormula 引擎适配层（T003）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.1（引擎首选 HyperFormula）、
 * §5.2（测试数据模型）、§7.3/§7.4（API 契约）；实施计划 §1、§2.3、§4（T003）。
 * 冻结引擎：HyperFormula 3.5.0（T001 实测可用，licenseKey 'gpl-v3'，
 * package-lock.json 锁定，无商业许可）。
 *
 * 职责边界：
 * - 本文件只做“已通过策略校验的公式”求值：调用方（T006/T007）须先跑
 *   `validateFormula`；`evaluate` 会再校验一次（防御性双重门禁），
 *   未通过策略的公式直接抛错，绝不送进引擎（否则 NOW() 等易变函数
 *   会引入不可复现的结果）。
 * - `evaluateFormula` 每次新建实例，用完即销毁（T003 冻结语义，
 *   测试钉死无跨调用残留）。批量求值（基线/变异套件）改用
 *   `EvaluationSession`：同一实例跨多次求值复用，只改动与上次
 *   不同的单元格，并保证每次求值前把上一个公式格恢复为当前表格
 *   的原始值（DEFECT-001 修复，见 handoffs/P014-DEFECT-001-FIX.md）；
 *   会话内求值结果与 `evaluateFormula` 逐项一致（有对照测试钉死）。
 *   `HyperFormulaEngine` 同一实例多次求值亦有相同恢复保证（T012
 *   P1-2 修复，见 handoffs/P014-T012-FIX-P1-2.md）：每次求值前把上
 *   一个公式格恢复为构造时表格的原始值，超出原表范围则恢复为空白。
 * - 错误映射只用 T002 冻结的 9 个码（types.ts ERROR_CODES）。
 *   引擎的 10 种 ErrorType 中 8 种可无损映射；`SPILL` 与 `LIC`
 *   不在冻结集合内——出现时 value 按 `#ERROR!` 计，原始错误字符串
 *   保留在结果的 `unmappedError` 字段，绝不静默改写（见 §6 登记）。
 *   两种情况在策略合法的公式下均不可达（动态数组被策略拒绝；
 *   licenseKey 固定为 'gpl-v3'），该分支只作防御。
 *
 * 已实测的引擎语义差异（探针见 handoffs/P014-T003.md §6）：
 * - 输入错误值 `{ error: "#NULL!" }` 在引擎内退化为字符串 "#NULL!"
 *  （HyperFormula 的错误字面量表不含 NULL）；其余 8 个冻结码均可
 *   无损往返。`#NULL!` 只可能来自用户输入的错误值，引擎自身永不产生。
 * - 引擎不支持字符串内 `""` 转义；策略按 Excel 语法接受，引擎求值
 *   返回 #ERROR!。
 * - 引擎不接受裸 TRUE/FALSE 字面量（报 #NAME?）；策略按
 *   UNKNOWN_NAME 拒绝。
 * - 引用超出已建表格的单元格视为空白（null）；范围超出部分 likewise。
 */
import {
  DetailedCellError,
  HyperFormula,
  type CellValue,
} from "hyperformula";
import {
  DEFAULT_FORMULA_CELL,
  ERROR_CODES,
  type ErrorCode,
  type Grid,
  type Value,
} from "../core/types.js";
import { parseCellAddress, validateGrid } from "../core/validate.js";
import {
  policyForArgumentSeparator,
  relocateFormula,
  validateFormula,
  type ArgumentSeparator,
} from "../core/formula-policy.js";

/** 引擎求值选项：参数分隔符（终审 R1 NEW-P2-2 的语法风格选择）。 */
export interface EngineOptions {
  /** 函数参数分隔符；省略时为 ","（Excel 风格，全部既有行为不变）。 */
  argumentSeparator?: ArgumentSeparator;
}

/** 冻结引擎许可键（T001 实测：licenseKey 'gpl-v3' 可用，无需商业许可）。 */
export const ENGINE_LICENSE_KEY = "gpl-v3" as const;

/** 冻结引擎版本（HyperFormula.version，T001 锁定 3.5.0）。 */
export const ENGINE_VERSION: string = HyperFormula.version;

/** 单次求值结果。 */
export interface EngineResult {
  /** 求值结果（T002 冻结 Value；错误只用冻结的 9 个码）。 */
  value: Value;
  /** 实际送进引擎的公式（已按 formulaCell 平移）。 */
  relocatedFormula: string;
  /** 引擎版本（HyperFormula.version）。 */
  engineVersion: string;
  /** 引擎报告的原始错误字符串（如 "#DIV/0!"），非错误时为 null。 */
  rawError: string | null;
  /**
   * 原始错误不在 T002 冻结的 9 个码中时为该原始字符串（此时 value
   * 按 #ERROR! 计）；在冻结集合内时为 null。
   */
  unmappedError: string | null;
}

/**
 * HyperFormula ErrorType → T002 冻结码。8 种可无损映射；
 * SPILL 与 LIC 无对应冻结码（见文件头），由 mapEngineValue 走
 * unmappedError 分支处理。
 */
const ENGINE_ERROR_TYPE_TO_CODE: Readonly<Record<string, ErrorCode>> = {
  DIV_BY_ZERO: "#DIV/0!",
  NAME: "#NAME?",
  VALUE: "#VALUE!",
  NUM: "#NUM!",
  NA: "#N/A",
  CYCLE: "#CYCLE!",
  REF: "#REF!",
  ERROR: "#ERROR!",
};

/**
 * 把引擎返回的原始 CellValue 映射为冻结 Value。
 * - 数字/字符串/布尔/null 原样返回；非有限数字按 #NUM! 计
 *  （引擎正常路径不产生，防御性分支）。
 * - DetailedCellError 按 type 查表映射；查不到的 type（SPILL/LIC）
 *   按 #ERROR! 计并保留原始字符串到 unmappedError。
 */
export function mapEngineValue(raw: CellValue): {
  value: Value;
  rawError: string | null;
  unmappedError: string | null;
} {
  if (raw === null || typeof raw === "number" || typeof raw === "string" || typeof raw === "boolean") {
    if (typeof raw === "number" && !Number.isFinite(raw)) {
      return { value: { error: "#NUM!" }, rawError: "#NUM!", unmappedError: null };
    }
    return { value: raw, rawError: null, unmappedError: null };
  }
  if (raw instanceof DetailedCellError) {
    const mapped = ENGINE_ERROR_TYPE_TO_CODE[raw.type];
    if (mapped !== undefined) {
      return { value: { error: mapped }, rawError: raw.value, unmappedError: null };
    }
    return { value: { error: "#ERROR!" }, rawError: raw.value, unmappedError: raw.value };
  }
  // 防御：未知形态的引擎返回值，不静默当作正常值。
  return { value: { error: "#ERROR!" }, rawError: String(raw), unmappedError: String(raw) };
}

/** Grid → HyperFormula buildFromArray 的原始内容（错误值传错误码字面量）。 */
function gridToRaw(grid: Grid): (string | number | boolean | null)[][] {
  return grid.map((row) =>
    row.map((cell) => {
      if (cell !== null && typeof cell === "object") {
        // 引擎解析 "#DIV/0!" 等字面量为错误格；"#NULL!" 例外，引擎内
        // 退化为字符串（见文件头），属已知限制，不在此处另行处理。
        return cell.error;
      }
      return cell;
    }),
  );
}

/**
 * 单张输入表的求值引擎（HyperFormula 3.5.0 单工作表实例）。
 * 构造时校验表格（validateGrid），非法输入直接抛错；用完须调 destroy()。
 *
 * 隔离保证（T012 P1-2 修复）：同一实例可多次求值，每次求值前把上一
 * 个公式格恢复为构造时表格在该位置的原始值（超出原表范围则恢复为
 * 空白），因此旧公式永不被后续求值读到（与 EvaluationSession 的恢复
 * 逻辑同源，见 handoffs/P014-T012-FIX-P1-2.md）；求值结果与
 * `evaluateFormula` 逐项一致（有对照测试钉死）。
 */
export class HyperFormulaEngine {
  private readonly hf: HyperFormula;
  private readonly loadedRaw: RawCell[][];
  private readonly argumentSeparator: ArgumentSeparator;
  private lastFormulaCell: CellPos | null = null;
  private isDestroyed = false;

  constructor(grid: Grid, options: EngineOptions = {}) {
    const issues = validateGrid(grid);
    if (issues.length > 0) {
      const first = issues[0] as { code: string; path: string; message: string };
      throw new Error(
        `输入表格非法：${first.message}（${first.code}，${first.path}）`,
      );
    }
    this.argumentSeparator = options.argumentSeparator ?? ",";
    this.loadedRaw = gridToRaw(grid);
    this.hf = HyperFormula.buildFromArray(this.loadedRaw, {
      licenseKey: ENGINE_LICENSE_KEY,
      // 语法风格选择（NEW-P2-2）：分号风格下引擎按 ";" 解析函数参数；
      // 逗号为 HyperFormula 默认，显式传入与默认行为一致（已实测）。
      functionArgSeparator: this.argumentSeparator,
    });
  }

  /** 引擎版本（HyperFormula.version）。 */
  get engineVersion(): string {
    return ENGINE_VERSION;
  }

  /** 实例是否已销毁。 */
  get destroyed(): boolean {
    return this.isDestroyed;
  }

  /**
   * 求值一条公式。
   * `formula` 是用户粘贴的原始公式（以默认位置 baseCell 书写）；
   * 按 formulaCell 平移后放入该单元格求值。baseCell 默认为 "C2"
   *（PROJECT_BOOK.md §5.2 默认位置）。
   * 公式须先通过 validateFormula（本函数会再校验一次，未通过抛错）。
   * formulaCell/baseCell 须为合法 A1 地址，否则抛 RangeError。
   */
  evaluate(
    formula: string,
    formulaCell: string = DEFAULT_FORMULA_CELL,
    baseCell: string = DEFAULT_FORMULA_CELL,
  ): EngineResult {
    if (this.isDestroyed) {
      throw new Error("引擎实例已销毁，不能再求值");
    }
    const policyResult = validateFormula(
      formula,
      policyForArgumentSeparator(this.argumentSeparator),
    );
    if (!policyResult.ok) {
      const first = policyResult.issues[0] as {
        code: string;
        message: string;
        span: [number, number];
      };
      throw new Error(
        `公式未通过策略校验：${first.message}（${first.code}，位置 ${first.span[0]}–${first.span[1]}）`,
      );
    }
    const cellPos = parseCellAddress(formulaCell);
    if (cellPos === null) {
      throw new RangeError(`公式放置单元格 ${JSON.stringify(formulaCell)} 不是合法的 A1 地址`);
    }
    const basePos = parseCellAddress(baseCell);
    if (basePos === null) {
      throw new RangeError(`公式基准单元格 ${JSON.stringify(baseCell)} 不是合法的 A1 地址`);
    }
    const relocated = relocateFormula(formula, basePos, cellPos);
    // 先把上一个公式格恢复为构造时表格在该位置的原始值（超出原表
    // 范围则恢复为空白）；与新公式格相同时跳过（下面直接覆盖为新
    // 公式）。不恢复时，后续求值会读到旧公式的残留结果（T012 P1-2）。
    if (
      this.lastFormulaCell !== null &&
      (this.lastFormulaCell.col !== cellPos.col ||
        this.lastFormulaCell.row !== cellPos.row)
    ) {
      const prev = this.lastFormulaCell;
      const restored = this.loadedRaw[prev.row - 1]?.[prev.col - 1] ?? null;
      this.hf.setCellContents(
        { sheet: 0, col: prev.col - 1, row: prev.row - 1 },
        restored,
      );
    }
    this.hf.setCellContents(
      { sheet: 0, col: cellPos.col - 1, row: cellPos.row - 1 },
      relocated,
    );
    const raw = this.hf.getCellValue({
      sheet: 0,
      col: cellPos.col - 1,
      row: cellPos.row - 1,
    });
    this.lastFormulaCell = cellPos;
    const mapped = mapEngineValue(raw);
    return {
      value: mapped.value,
      relocatedFormula: relocated,
      engineVersion: ENGINE_VERSION,
      rawError: mapped.rawError,
      unmappedError: mapped.unmappedError,
    };
  }

  /** 释放引擎实例；重复调用无副作用。 */
  destroy(): void {
    if (!this.isDestroyed) {
      this.isDestroyed = true;
      this.hf.destroy();
    }
  }
}

/**
 * 一次性求值（每调用新建实例，用完即销毁；无跨 formulaCell 残留问题）。
 * 与 HyperFormulaEngine.evaluate 的参数/语义完全一致。
 */
export function evaluateFormula(
  formula: string,
  grid: Grid,
  formulaCell: string = DEFAULT_FORMULA_CELL,
  baseCell: string = DEFAULT_FORMULA_CELL,
  options: EngineOptions = {},
): EngineResult {
  const engine = new HyperFormulaEngine(grid, options);
  try {
    return engine.evaluate(formula, formulaCell, baseCell);
  } finally {
    engine.destroy();
  }
}

/** 原始单元格值（gridToRaw 的输出形态；错误值已转为错误码字面量）。 */
type RawCell = string | number | boolean | null;

/** A1 地址对应的 0 起计行列（与 parseCellAddress 的 {col,row} 一致，1 起计）。 */
interface CellPos {
  col: number;
  row: number;
}

/**
 * 批量求值会话（DEFECT-001 修复，P014-T011 性能门槛 P95 ≤ 1.5s）。
 *
 * 实测（tests/perf/probe-defect001.ts，200 次/项，P95 场景表格与公式）：
 * buildFromArray + destroy 单独约 12.5ms/次，占每次求值 ≈11.2ms 的
 * 全部成本；复用实例只写公式 + 读值约 0.2–0.45ms/次。780 次求值
 * （64 变异体 × 12 案例 + 12 基线）因此从约 7.5s 降至 0.5s 以内。
 *
 * 隔离保证（与 `evaluateFormula` 逐项一致，有对照测试钉死）：
 * - 会话记住当前表内各格的原始值（`loadedRaw`）。每次求值只把与
 *   上次不同的格子写回引擎；上一个公式格在求值前恢复为当前表格
 *   在该位置的原始值（若该格超出当前表格范围则恢复为空白），因此
 *   旧公式永不被后续求值读到（T003 钉死的残留场景：`=$C$2+1` 在
 *   D2 仍得 1，不是 61）。
 * - 表格尺寸变化时用 `setSheetContent` 整表重置（实测约 0.66ms/次，
 *   仍远快于新建实例），再继续差分复用。
 * - 策略校验、引用平移、错误映射与 `HyperFormulaEngine.evaluate`
 *   完全相同；求值抛错的语义也相同（调用方按原有方式处理）。
 * - 会话不是线程安全的：同一时刻只供一次 runBaseline /
 *   runMutationSuite 顺序使用；用完须调 destroy()。
 */
export class EvaluationSession {
  private readonly hf: HyperFormula;
  private readonly argumentSeparator: ArgumentSeparator;
  private loadedRaw: RawCell[][];
  private lastFormulaCell: CellPos | null = null;
  private isDestroyed = false;

  constructor(grid: Grid, options: EngineOptions = {}) {
    const issues = validateGrid(grid);
    if (issues.length > 0) {
      const first = issues[0] as { code: string; path: string; message: string };
      throw new Error(
        `输入表格非法：${first.message}（${first.code}，${first.path}）`,
      );
    }
    this.argumentSeparator = options.argumentSeparator ?? ",";
    this.loadedRaw = gridToRaw(grid);
    this.hf = HyperFormula.buildFromArray(this.loadedRaw, {
      licenseKey: ENGINE_LICENSE_KEY,
      functionArgSeparator: this.argumentSeparator,
    });
  }

  /** 引擎版本（HyperFormula.version）。 */
  get engineVersion(): string {
    return ENGINE_VERSION;
  }

  /** 会话是否已销毁。 */
  get destroyed(): boolean {
    return this.isDestroyed;
  }

  /**
   * 在会话内求值一条公式，语义与 `evaluateFormula` 完全一致。
   * `grid` 是本次求值的完整输入表（通常由调用方对同一张基表做
   * inputPatch 得到）；`formula`、`formulaCell`、`baseCell` 的
   * 含义与 `HyperFormulaEngine.evaluate` 相同。
   */
  evaluate(
    formula: string,
    grid: Grid,
    formulaCell: string = DEFAULT_FORMULA_CELL,
    baseCell: string = DEFAULT_FORMULA_CELL,
  ): EngineResult {
    if (this.isDestroyed) {
      throw new Error("求值会话已销毁，不能再求值");
    }
    const policyResult = validateFormula(
      formula,
      policyForArgumentSeparator(this.argumentSeparator),
    );
    if (!policyResult.ok) {
      const first = policyResult.issues[0] as {
        code: string;
        message: string;
        span: [number, number];
      };
      throw new Error(
        `公式未通过策略校验：${first.message}（${first.code}，位置 ${first.span[0]}–${first.span[1]}）`,
      );
    }
    const cellPos = parseCellAddress(formulaCell);
    if (cellPos === null) {
      throw new RangeError(`公式放置单元格 ${JSON.stringify(formulaCell)} 不是合法的 A1 地址`);
    }
    const basePos = parseCellAddress(baseCell);
    if (basePos === null) {
      throw new RangeError(`公式基准单元格 ${JSON.stringify(baseCell)} 不是合法的 A1 地址`);
    }
    const raw = gridToRaw(grid);

    // 表格尺寸变化：整表重置（调用方正常路径不走这里；防御分支）。
    if (
      raw.length !== this.loadedRaw.length ||
      raw.some((row, r) => row.length !== (this.loadedRaw[r] as RawCell[]).length)
    ) {
      this.hf.setSheetContent(0, raw);
      this.loadedRaw = raw;
      this.lastFormulaCell = null;
    } else {
      // ① 先把上一个公式格恢复为当前表格在该位置的原始值（若该格
      // 超出当前表格范围则恢复为空白）；与新公式格相同时跳过（下面
      // 第③步会直接覆盖为新公式）。
      if (
        this.lastFormulaCell !== null &&
        (this.lastFormulaCell.col !== cellPos.col ||
          this.lastFormulaCell.row !== cellPos.row)
      ) {
        const prev = this.lastFormulaCell;
        const restored =
          raw[prev.row - 1]?.[prev.col - 1] ?? null;
        this.hf.setCellContents(
          { sheet: 0, col: prev.col - 1, row: prev.row - 1 },
          restored,
        );
      }
      // ② 只把与上次不同的数据格写回引擎。
      for (let r = 0; r < raw.length; r++) {
        const row = raw[r] as RawCell[];
        const loadedRow = this.loadedRaw[r] as RawCell[];
        for (let c = 0; c < row.length; c++) {
          if (row[c] !== loadedRow[c]) {
            this.hf.setCellContents(
              { sheet: 0, col: c, row: r },
              row[c] as RawCell,
            );
          }
        }
      }
      this.loadedRaw = raw;
    }

    // ③ 写新公式、读值、映射（与 HyperFormulaEngine.evaluate 相同）。
    const relocated = relocateFormula(formula, basePos, cellPos);
    this.hf.setCellContents(
      { sheet: 0, col: cellPos.col - 1, row: cellPos.row - 1 },
      relocated,
    );
    const rawValue = this.hf.getCellValue({
      sheet: 0,
      col: cellPos.col - 1,
      row: cellPos.row - 1,
    });
    this.lastFormulaCell = cellPos;
    const mapped = mapEngineValue(rawValue);
    return {
      value: mapped.value,
      relocatedFormula: relocated,
      engineVersion: ENGINE_VERSION,
      rawError: mapped.rawError,
      unmappedError: mapped.unmappedError,
    };
  }

  /** 释放会话与引擎实例；重复调用无副作用。 */
  destroy(): void {
    if (!this.isDestroyed) {
      this.isDestroyed = true;
      this.hf.destroy();
    }
  }
}

/** 冻结错误码表（供调用方/测试核对引擎映射完备性）。 */
export const FROZEN_ERROR_CODES: readonly ErrorCode[] = ERROR_CODES;
