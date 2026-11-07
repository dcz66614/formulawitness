/**
 * P014 公式试车台 FormulaWitness — 公式 allowlist 与引用平移（T003）
 *
 * 唯一权威来源：PROJECT_BOOK.md 1.0.0 §5.1（支持范围冻结）、§2.1/§2.2
 *（非目标）、§5.2（formulaCell 放置语义）；实施计划 §1、§2.3、§4（T003）。
 *
 * 本文件只做公式文本层面的策略判定，不执行公式：
 * - `validateFormula`：按冻结支持函数表放行，拒绝未知函数、外部引用、
 *   易变函数、不支持的运算符与语法，并给出稳定代码 + 位置区间 + 中文消息。
 * - `relocateFormula`：把公式从一个放置单元格平移到另一个（相对引用按
 *   位移移动，绝对引用不动；移出表格上/左边界的引用替换为 `#REF!`，
 *   该字面量由引擎按冻结码求值）。
 *
 * 与 T002 冻结契约的关系（已登记，须主控裁决）：
 * 实施计划 §2.3 写 `validateFormula(formula, policy): ValidationResult`，
 * 但 T002 冻结的 `ValidationIssueCode` 联合类型只含表格/案例/变异体的
 * 28 个码，没有公式策略码；向该联合类型加码属于契约变更，按计划 §6
 * 须走冻结修订流程，T003 不得擅自改 `src/core/types.ts`。因此本文件
 * 定义独立的 `FormulaIssueCode` / `FormulaIssue` /
 * `FormulaValidationResult`，与 T002 的 `ValidationResult` 形状平行
 * （code + path + message，另加精确位置 span）。若后续修订把公式码
 * 并入冻结联合类型，本文件只需改类型别名，判定逻辑不变。
 *
 * 实测依据（HyperFormula 3.5.0，见 handoffs/P014-T003.md §6）：
 * - 引擎函数名/引用大小写不敏感；函数名与 `(` 之间不允许空白。
 * - 引擎不支持裸 `TRUE`/`FALSE` 字面量（报 #NAME?），`TRUE()`/`FALSE()`
 *   是函数；本策略按冻结函数表拒绝两者（裸名报 UNKNOWN_NAME，
 *   函数调用报 UNKNOWN_FUNCTION）。
 * - 引擎不支持字符串内 `""` 转义；本策略按 Excel 语法接受 `""`，
 *   引擎求值时返回 #ERROR!（差异已登记，见适配层）。
 */
import {
  columnLabelToIndex,
  indexToColumnLabel,
  relativeShift,
} from "./validate.js";
import type { CellPosition } from "./types.js";

// ---------------------------------------------------------------------------
// 冻结支持函数表（PROJECT_BOOK.md §5.1）
// ---------------------------------------------------------------------------

/** 首版唯一支持的 13 个函数（PROJECT_BOOK.md §5.1 原文）。 */
export const SUPPORTED_FUNCTIONS = [
  "SUM",
  "AVERAGE",
  "COUNT",
  "COUNTA",
  "IF",
  "AND",
  "OR",
  "SUMIF",
  "COUNTIF",
  "ROUND",
  "MIN",
  "MAX",
  "ABS",
] as const;

export type SupportedFunction = (typeof SUPPORTED_FUNCTIONS)[number];

/**
 * 易变函数（PROJECT_BOOK.md §2.2、§5.1：NOW、TODAY、RAND 等全部拒绝）。
 * 采用 Excel 易变函数全集；其中 OFFSET/INDIRECT/INFO/CELL 即便不在
 * allowlist 也会先按易变函数定性，以便拒绝原因精确。
 */
export const VOLATILE_FUNCTIONS = [
  "NOW",
  "TODAY",
  "RAND",
  "RANDBETWEEN",
  "OFFSET",
  "INDIRECT",
  "INFO",
  "CELL",
] as const;

/** 各支持函数的参数个数范围 [最少, 最多]（按 Excel/HyperFormula 常规定义）。 */
const FUNCTION_ARITY: Readonly<Record<string, readonly [number, number]>> = {
  SUM: [1, 255],
  AVERAGE: [1, 255],
  COUNT: [1, 255],
  COUNTA: [1, 255],
  IF: [2, 3],
  AND: [1, 255],
  OR: [1, 255],
  SUMIF: [2, 3],
  COUNTIF: [2, 2],
  ROUND: [2, 2],
  MIN: [1, 255],
  MAX: [1, 255],
  ABS: [1, 1],
};

/**
 * 函数参数分隔符（终审 R1 NEW-P2-2：项目书 line 59 承诺“选择 Excel 风格
 * 或 Google Sheets 风格语法配置（MVP 默认 Excel 风格逗号分隔）”）。
 * - ","：Excel 风格（默认；全部既有行为与 Golden 不变）。
 * - ";"：Google Sheets 风格（逗号作小数分隔的区域所用写法；数字字面量
 *   仍用小数点，与本工具的十进制解析一致）。
 * 分隔符只决定函数参数之间接受哪种记号；变异体生成与引用平移均为
 * 原文 span 拼接，分隔符原样保留。
 */
export type ArgumentSeparator = "," | ";";

/** 公式策略：允许的函数表 + 易变函数表 + 参数分隔符；调用方可传入收紧/放宽的策略。 */
export interface FormulaPolicy {
  allowedFunctions: readonly string[];
  volatileFunctions: readonly string[];
  argumentSeparator: ArgumentSeparator;
}

/** 默认策略：冻结 13 函数 + Excel 易变函数全集 + Excel 风格逗号分隔。 */
export const DEFAULT_FORMULA_POLICY: FormulaPolicy = {
  allowedFunctions: SUPPORTED_FUNCTIONS,
  volatileFunctions: VOLATILE_FUNCTIONS,
  argumentSeparator: ",",
};

/**
 * 按参数分隔符取策略：其余字段与默认策略一致。
 * 调用方（UI、Worker、变异执行）按用户选择的语法风格传入。
 */
export function policyForArgumentSeparator(
  separator: ArgumentSeparator,
): FormulaPolicy {
  return { ...DEFAULT_FORMULA_POLICY, argumentSeparator: separator };
}

// ---------------------------------------------------------------------------
// 校验问题类型（独立于 T002 冻结码，见文件头说明）
// ---------------------------------------------------------------------------

export type FormulaIssueCode =
  | "EMPTY_FORMULA"
  | "MISSING_EQUALS"
  | "UNKNOWN_FUNCTION"
  | "VOLATILE_FUNCTION"
  | "EXTERNAL_REFERENCE"
  | "STRUCTURED_REFERENCE"
  | "UNSUPPORTED_OPERATOR"
  | "UNSUPPORTED_SYNTAX"
  | "UNKNOWN_NAME"
  | "WRONG_ARGUMENT_COUNT"
  | "INVALID_CELL_REFERENCE";

/** 一条公式策略问题：稳定代码 + 定位路径 + 中文消息 + 公式内半开区间。 */
export interface FormulaIssue {
  code: FormulaIssueCode;
  path: string;
  message: string;
  /** 公式字符串中的半开区间 [start, end]，指向问题片段。 */
  span: [number, number];
}

/** 公式校验结果：ok 当且仅当 issues 为空；另附用到的支持函数表。 */
export interface FormulaValidationResult {
  ok: boolean;
  issues: FormulaIssue[];
  /** 公式中实际用到的支持函数（大写、去重、按字母序）。 */
  functionsUsed: string[];
}

function formulaIssue(
  code: FormulaIssueCode,
  message: string,
  span: [number, number],
): FormulaIssue {
  return { code, path: "formula", message, span };
}

// ---------------------------------------------------------------------------
// 词法分析
// ---------------------------------------------------------------------------

type TokenKind =
  | "number"
  | "string"
  | "ident"
  | "cell"
  | "op"
  | "lparen"
  | "rparen"
  | "comma"
  | "colon"
  | "bang"
  | "lbracket"
  | "rbracket"
  | "percent"
  | "amp"
  | "hash"
  | "lbrace"
  | "rbrace"
  | "semicolon"
  | "quote"
  | "eof";

export interface FormulaToken {
  kind: TokenKind;
  text: string;
  /** 公式字符串中的半开区间 [start, end]。 */
  start: number;
  end: number;
  /** 仅 ident：其后是否紧跟 `(`（无空白），即函数调用形态。 */
  adjacentParen?: boolean;
  /** 仅 cell：解析后的位置与锁定标志。 */
  cell?: {
    row: number;
    col: number;
    rowLocked: boolean;
    colLocked: boolean;
  };
}

/** 单元格引用词形：可选 $ + 1–3 位列标 + 可选 $ + 行号。 */
const CELL_WORD_RE = /^(\$?)([A-Za-z]{1,3})(\$?)([0-9]+)$/;
/** 数字字面量：整数/小数/科学计数法（含 .5 与 5. 两种形式）。 */
const NUMBER_RE = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

function isWordStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}

function isWordChar(ch: string): boolean {
  // `.` 也算词字符，使 Book.xlsx 这类带点名字被扫成一个标识，
  // 以便解析器按外部引用定性（而不是在 `.` 处先报词法错）。
  return /[A-Za-z0-9_$.]/.test(ch);
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
}

interface LexOutput {
  tokens: FormulaToken[];
  issues: FormulaIssue[];
}

/**
 * 对公式体（不含开头的 `=`）做词法分析。`offset` 为公式体在完整公式
 * 字符串中的起始下标（恒为 1），用于把 span 换算回完整公式坐标。
 * 词法问题全部收集返回；语法问题由解析器处理。
 */
export function tokenizeFormula(body: string, offset = 1): LexOutput {
  const tokens: FormulaToken[] = [];
  const issues: FormulaIssue[] = [];
  let i = 0;
  const push = (
    kind: TokenKind,
    start: number,
    end: number,
    extra?: Partial<FormulaToken>,
  ): void => {
    tokens.push({ kind, text: body.slice(start, end), start: start + offset, end: end + offset, ...extra });
  };

  while (i < body.length) {
    const ch = body[i] as string;
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }
    // 数字：数字开头，或 `.` 后紧跟数字。
    if (isDigit(ch) || (ch === "." && isDigit(body[i + 1] ?? ""))) {
      const match = NUMBER_RE.exec(body.slice(i));
      if (match === null) {
        issues.push(
          formulaIssue("UNSUPPORTED_SYNTAX", `无法解析的数字 ${JSON.stringify(ch)}`, [i + offset, i + 1 + offset]),
        );
        i += 1;
        continue;
      }
      push("number", i, i + match[0].length);
      i += match[0].length;
      continue;
    }
    // 字符串：Excel 风格，`""` 转义为一个双引号。
    if (ch === '"') {
      const start = i;
      let j = i + 1;
      let closed = false;
      while (j < body.length) {
        if (body[j] === '"') {
          if (body[j + 1] === '"') {
            j += 2;
          } else {
            j += 1;
            closed = true;
            break;
          }
        } else {
          j += 1;
        }
      }
      if (!closed) {
        issues.push(
          formulaIssue("UNSUPPORTED_SYNTAX", "字符串缺少闭合的双引号", [start + offset, body.length + offset]),
        );
        break;
      }
      push("string", start, j);
      i = j;
      continue;
    }
    // 单词：函数名、单元格引用、裸名。`$` 开头只可能是单元格引用。
    if (isWordStart(ch)) {
      const start = i;
      while (i < body.length && isWordChar(body[i] as string)) {
        i += 1;
      }
      const word = body.slice(start, i);
      const adjacentParen = body[i] === "(";
      const cellMatch = CELL_WORD_RE.exec(word);
      if (cellMatch !== null && !adjacentParen) {
        // 形如 A1 / $A$1 / B$2 的单元格引用；紧跟 `(` 时按函数名处理
        //（如 LOG10(…) 应报 UNKNOWN_FUNCTION 而非误判为单元格）。
        const row = Number.parseInt(cellMatch[4] as string, 10);
        if (!Number.isSafeInteger(row) || row < 1) {
          issues.push(
            formulaIssue(
              "INVALID_CELL_REFERENCE",
              `单元格引用 ${JSON.stringify(word)} 的行号无效`,
              [start + offset, i + offset],
            ),
          );
        } else {
          push("cell", start, i, {
            cell: {
              row,
              col: columnLabelToIndex(cellMatch[2] as string),
              rowLocked: cellMatch[3] === "$",
              colLocked: cellMatch[1] === "$",
            },
          });
        }
      } else {
        push("ident", start, i, { adjacentParen });
      }
      continue;
    }
    // 两字符比较运算符。
    const two = body.slice(i, i + 2);
    if (two === "<>" || two === ">=" || two === "<=") {
      push("op", i, i + 2);
      i += 2;
      continue;
    }
    // 单字符记号。
    switch (ch) {
      case "+":
      case "-":
      case "*":
      case "/":
      case "^":
      case "=":
      case ">":
      case "<":
        push("op", i, i + 1);
        i += 1;
        break;
      case "(":
        push("lparen", i, i + 1);
        i += 1;
        break;
      case ")":
        push("rparen", i, i + 1);
        i += 1;
        break;
      case ",":
        push("comma", i, i + 1);
        i += 1;
        break;
      case ":":
        push("colon", i, i + 1);
        i += 1;
        break;
      case ";":
        push("semicolon", i, i + 1);
        i += 1;
        break;
      case "%":
        push("percent", i, i + 1);
        i += 1;
        break;
      case "&":
        push("amp", i, i + 1);
        i += 1;
        break;
      case "#":
        push("hash", i, i + 1);
        i += 1;
        break;
      case "{":
        push("lbrace", i, i + 1);
        i += 1;
        break;
      case "}":
        push("rbrace", i, i + 1);
        i += 1;
        break;
      case "'":
        push("quote", i, i + 1);
        i += 1;
        break;
      case "!":
        push("bang", i, i + 1);
        i += 1;
        break;
      case "[":
        push("lbracket", i, i + 1);
        i += 1;
        break;
      case "]":
        push("rbracket", i, i + 1);
        i += 1;
        break;
      default:
        issues.push(
          formulaIssue(
            "UNSUPPORTED_SYNTAX",
            `不支持的字符 ${JSON.stringify(ch)}`,
            [i + offset, i + 1 + offset],
          ),
        );
        i += 1;
        break;
    }
  }
  tokens.push({ kind: "eof", text: "", start: body.length + offset, end: body.length + offset });
  return { tokens, issues };
}

// ---------------------------------------------------------------------------
// 语法分析（递归下降；首个结构/策略问题即停）
// ---------------------------------------------------------------------------

class FormulaParseError extends Error {
  readonly issue: FormulaIssue;
  constructor(issue: FormulaIssue) {
    super(issue.message);
    this.issue = issue;
  }
}

const COMPARISON_OPS = new Set(["=", "<>", ">", ">=", "<", "<="]);

class Parser {
  private pos = 0;
  private readonly functionsUsed = new Set<string>();

  constructor(
    private readonly tokens: FormulaToken[],
    private readonly policy: FormulaPolicy,
  ) {}

  private peek(): FormulaToken {
    return this.tokens[this.pos] as FormulaToken;
  }

  private next(): FormulaToken {
    const token = this.tokens[this.pos] as FormulaToken;
    this.pos += 1;
    return token;
  }

  private fail(code: FormulaIssueCode, message: string, token: FormulaToken): never {
    throw new FormulaParseError(
      formulaIssue(code, message, [token.start, token.end]),
    );
  }

  /** 入口：解析一整个表达式，并要求恰好到结尾。 */
  parseWhole(): string[] {
    this.parseComparison();
    const token = this.peek();
    if (token.kind === "percent") {
      this.fail("UNSUPPORTED_OPERATOR", "不支持百分号运算符（%）；请改用 /100", token);
    }
    if (token.kind === "amp") {
      this.fail("UNSUPPORTED_OPERATOR", "不支持连接运算符（&）；只支持 + - * / ^ 与比较", token);
    }
    if (token.kind !== "eof") {
      this.fail(
        "UNSUPPORTED_SYNTAX",
        `公式在 ${JSON.stringify(token.text)} 处有多余内容`,
        token,
      );
    }
    return [...this.functionsUsed].sort();
  }

  private parseComparison(): void {
    this.parseAdditive();
    const token = this.peek();
    if (token.kind === "op" && COMPARISON_OPS.has(token.text)) {
      this.next();
      this.parseAdditive();
      const after = this.peek();
      if (after.kind === "op" && COMPARISON_OPS.has(after.text)) {
        this.fail("UNSUPPORTED_SYNTAX", "不支持链式比较（如 A1>B1>C1），请分开写", after);
      }
    }
  }

  private parseAdditive(): void {
    this.parseMultiplicative();
    for (;;) {
      const token = this.peek();
      if (token.kind === "op" && (token.text === "+" || token.text === "-")) {
        this.next();
        this.parseMultiplicative();
      } else {
        return;
      }
    }
  }

  private parseMultiplicative(): void {
    this.parsePower();
    for (;;) {
      const token = this.peek();
      if (token.kind === "op" && (token.text === "*" || token.text === "/")) {
        this.next();
        this.parsePower();
      } else {
        return;
      }
    }
  }

  private parsePower(): void {
    this.parseUnary();
    for (;;) {
      const token = this.peek();
      if (token.kind === "op" && token.text === "^") {
        this.next();
        this.parseUnary();
      } else {
        return;
      }
    }
  }

  private parseUnary(): void {
    const token = this.peek();
    if (token.kind === "op" && (token.text === "+" || token.text === "-")) {
      this.next();
      this.parseUnary();
      return;
    }
    this.parsePrimary();
  }

  private parsePrimary(): void {
    const token = this.peek();
    switch (token.kind) {
      case "number":
      case "string":
        this.next();
        return;
      case "lparen":
        this.next();
        this.parseComparison();
        if (this.peek().kind !== "rparen") {
          this.fail("UNSUPPORTED_SYNTAX", "缺少右括号", this.peek());
        }
        this.next();
        return;
      case "cell": {
        this.next();
        // 范围：单元格 `:` 单元格。
        if (this.peek().kind === "colon") {
          this.next();
          const end = this.peek();
          if (end.kind !== "cell") {
            this.fail("INVALID_CELL_REFERENCE", "范围需要两个单元格引用（如 A1:B2）", end);
          }
          this.next();
        }
        return;
      }
      case "ident": {
        // 标识后紧跟 `!` 是跨表引用（如 Sheet1!A1），紧跟 `[` 是
        // 结构化表引用（如 Table1[列名]）；两者都在此定性为外部引用，
        // 而不是按裸名/未知函数处理。
        const after = this.tokens[this.pos + 1];
        if (after !== undefined && after.kind === "bang") {
          this.fail("EXTERNAL_REFERENCE", "不支持跨表引用（如 Sheet1!A1）；只支持单工作表", after);
        }
        if (after !== undefined && after.kind === "lbracket") {
          this.fail("EXTERNAL_REFERENCE", "不支持结构化表引用（如 Table1[列名]）；只支持单元格与范围", after);
        }
        this.parseFunctionOrName(token);
        return;
      }
      case "bang":
        this.fail("EXTERNAL_REFERENCE", "不支持跨表引用（如 Sheet1!A1）；只支持单工作表", token);
        break;
      case "lbracket":
      case "rbracket":
        this.fail(
          "EXTERNAL_REFERENCE",
          "不支持外部工作簿引用（如 [Book.xlsx]Sheet1!A1）与结构化表引用",
          token,
        );
        break;
      case "percent":
        this.fail("UNSUPPORTED_OPERATOR", "不支持百分号运算符（%）；请改用 /100", token);
        break;
      case "amp":
        this.fail("UNSUPPORTED_OPERATOR", "不支持连接运算符（&）；只支持 + - * / ^ 与比较", token);
        break;
      case "hash":
      case "lbrace":
      case "rbrace":
        this.fail("UNSUPPORTED_SYNTAX", "不支持动态数组与数组常量；只支持单个公式", token);
        break;
      case "comma":
        this.fail(
          "UNSUPPORTED_SYNTAX",
          this.policy.argumentSeparator === ";"
            ? "不支持逗号分隔参数；请用分号分隔"
            : `意外的记号 ${JSON.stringify(token.text)}`,
          token,
        );
        break;
      case "semicolon":
        this.fail(
          "UNSUPPORTED_SYNTAX",
          this.policy.argumentSeparator === ";"
            ? "分号后缺少参数"
            : "不支持分号分隔参数；请用逗号分隔",
          token,
        );
        break;
      case "quote":
        this.fail("EXTERNAL_REFERENCE", "不支持带引号的工作表名（如 'Sheet 1'!A1）；只支持单工作表", token);
        break;
      case "eof":
        this.fail("UNSUPPORTED_SYNTAX", "公式不完整，缺少操作数", token);
        break;
      default:
        this.fail("UNSUPPORTED_SYNTAX", `意外的记号 ${JSON.stringify(token.text)}`, token);
        break;
    }
  }

  private parseFunctionOrName(token: FormulaToken): void {
    const name = token.text.toUpperCase();
    // 紧跟 `(` 才是函数调用；否则是裸名（命名表达式/TRUE/FALSE 等）。
    if (token.adjacentParen !== true) {
      this.fail(
        "UNKNOWN_NAME",
        `不支持的名称 ${JSON.stringify(token.text)}；只支持单元格引用与冻结函数表中的函数`,
        token,
      );
    }
    this.next(); // 消耗函数名
    if (this.peek().kind !== "lparen") {
      this.fail("UNSUPPORTED_SYNTAX", `函数 ${name} 后缺少左括号`, this.peek());
    }
    this.next(); // 消耗 (
    // 易变函数先定性（即使不在 allowlist，也给出精确原因）。
    if ((this.policy.volatileFunctions as readonly string[]).includes(name)) {
      this.fail(
        "VOLATILE_FUNCTION",
        `易变函数 ${name} 不支持：每次计算结果可能不同，无法做可复现验收`,
        token,
      );
    }
    if (!(this.policy.allowedFunctions as readonly string[]).includes(name)) {
      this.fail(
        "UNKNOWN_FUNCTION",
        `函数 ${name} 不在首版支持范围内；支持的函数为 ${this.policy.allowedFunctions.join("、")}`,
        token,
      );
    }
    this.functionsUsed.add(name);
    // 参数：expr (sep expr)*，空参数表计 0 个；sep 由策略的参数分隔符决定。
    let argCount = 0;
    const separatorKind: "comma" | "semicolon" =
      this.policy.argumentSeparator === ";" ? "semicolon" : "comma";
    const separatorLabel = this.policy.argumentSeparator === ";" ? "分号" : "逗号";
    if (this.peek().kind === "rparen") {
      this.next();
    } else {
      for (;;) {
        this.parseComparison();
        argCount += 1;
        const sep = this.peek();
        if (sep.kind === separatorKind) {
          this.next();
          continue;
        }
        if (sep.kind === "rparen") {
          this.next();
          break;
        }
        this.fail("UNSUPPORTED_SYNTAX", `函数 ${name} 的参数之间请用${separatorLabel}分隔`, sep);
      }
    }
    const arity = FUNCTION_ARITY[name];
    if (arity !== undefined && (argCount < arity[0] || argCount > arity[1])) {
      const expected =
        arity[0] === arity[1]
          ? `${arity[0]} 个`
          : `${arity[0]}–${arity[1]} 个`;
      this.fail(
        "WRONG_ARGUMENT_COUNT",
        `函数 ${name} 需要 ${expected}参数，当前 ${argCount} 个`,
        token,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 对外入口
// ---------------------------------------------------------------------------

/**
 * 校验一条公式（IMPLEMENTATION_PLAN.md §2.3 原型）。
 * 规则：必须以 `=` 开头；函数须在策略 allowlist 内；拒绝外部引用、
 * 易变函数、不支持的运算符与语法；参数个数按冻结表核对。
 * 返回独立的 FormulaValidationResult（类型说明见文件头）。
 */
export function validateFormula(
  formula: unknown,
  policy: FormulaPolicy = DEFAULT_FORMULA_POLICY,
): FormulaValidationResult {
  if (typeof formula !== "string" || formula.length === 0) {
    return {
      ok: false,
      issues: [
        formulaIssue("EMPTY_FORMULA", "公式必须是非空字符串", [0, 0]),
      ],
      functionsUsed: [],
    };
  }
  if (!formula.startsWith("=")) {
    return {
      ok: false,
      issues: [
        formulaIssue("MISSING_EQUALS", "公式必须以 = 开头", [0, 1]),
      ],
      functionsUsed: [],
    };
  }
  const { tokens, issues } = tokenizeFormula(formula.slice(1), 1);
  if (issues.length > 0) {
    return { ok: false, issues, functionsUsed: [] };
  }
  try {
    const functionsUsed = new Parser(tokens, policy).parseWhole();
    return { ok: true, issues: [], functionsUsed };
  } catch (error) {
    if (error instanceof FormulaParseError) {
      return { ok: false, issues: [error.issue], functionsUsed: [] };
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// 引用平移（T002 §4：公式字符串内相对引用的实际平移是 T003 的工作）
// ---------------------------------------------------------------------------

/**
 * 把已通过策略校验的公式从 `from` 单元格平移到 `to` 单元格：
 * 相对引用按位移移动，`$` 锁定的行/列不动；范围两端各自独立平移。
 * 移出表格上/左边界（行 < 1 或列 < 1）的引用替换为 `#REF!`
 *（单个引用如此；范围任一端出界则整个范围替换为 `#REF!`），该字面量
 * 由引擎按冻结码 `#REF!` 求值（实测见 handoffs/P014-T003.md §6）。
 * 位移为零时原样返回；公式非法或不是以 `=` 开头时原样返回
 *（调用方应先跑 validateFormula，本函数不做二次校验）。
 */
export function relocateFormula(
  formula: string,
  from: CellPosition,
  to: CellPosition,
): string {
  const shift = relativeShift(from, to);
  if (shift.dRow === 0 && shift.dCol === 0) {
    return formula;
  }
  if (typeof formula !== "string" || !formula.startsWith("=")) {
    return formula;
  }
  const { tokens, issues } = tokenizeFormula(formula.slice(1), 1);
  if (issues.length > 0) {
    return formula;
  }
  const shiftCell = (cell: NonNullable<FormulaToken["cell"]>): string | null => {
    const col = cell.colLocked ? cell.col : cell.col + shift.dCol;
    const row = cell.rowLocked ? cell.row : cell.row + shift.dRow;
    if (col < 1 || row < 1) {
      return null;
    }
    return `${cell.colLocked ? "$" : ""}${indexToColumnLabel(col)}${cell.rowLocked ? "$" : ""}${row}`;
  };
  const edits: Array<{ start: number; end: number; text: string }> = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as FormulaToken;
    if (token.kind !== "cell" || token.cell === undefined) {
      continue;
    }
    const colon = tokens[i + 1];
    const endCell = tokens[i + 2];
    if (
      colon !== undefined &&
      colon.kind === "colon" &&
      endCell !== undefined &&
      endCell.kind === "cell" &&
      endCell.cell !== undefined
    ) {
      const movedStart = shiftCell(token.cell);
      const movedEnd = shiftCell(endCell.cell);
      if (movedStart === null || movedEnd === null) {
        edits.push({ start: token.start, end: endCell.end, text: "#REF!" });
      } else {
        edits.push({ start: token.start, end: token.end, text: movedStart });
        edits.push({ start: endCell.start, end: endCell.end, text: movedEnd });
      }
      i += 2;
    } else {
      const moved = shiftCell(token.cell);
      edits.push({ start: token.start, end: token.end, text: moved ?? "#REF!" });
    }
  }
  let out = formula;
  for (let k = edits.length - 1; k >= 0; k--) {
    const edit = edits[k] as { start: number; end: number; text: string };
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }
  return out;
}
