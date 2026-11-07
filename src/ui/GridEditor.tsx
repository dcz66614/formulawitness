/**
 * P014 公式试车台 — 样本表格编辑区（T009）
 *
 * 项目书 §6.1：轻量网格、TSV 粘贴、空白/重复/边界标签。
 * 单元格直接编辑（文本输入框，失焦即按 UI 转换规则解析）；
 * 也可整表粘贴 TSV。表格尺寸上限 200 行 × 20 列（冻结常量）。
 */
import { useEffect, useState } from "react";
import type { Grid, Value } from "../core/types.js";
import { MAX_GRID_COLS, MAX_GRID_ROWS } from "../core/types.js";
import { indexToColumnLabel } from "../core/validate.js";
import { formatValue, gridToTsv, parseCellValue, parseTsv } from "./format.js";

interface GridEditorProps {
  grid: Grid;
  onGridChange: (grid: Grid) => void;
  disabled: boolean;
}

export function GridEditor({
  grid,
  onGridChange,
  disabled,
}: GridEditorProps): React.JSX.Element {
  const [tsvText, setTsvText] = useState(() => gridToTsv(grid));
  const [tsvNotice, setTsvNotice] = useState<string | null>(null);
  // P2-11：单元格编辑后 TSV 文本框同步刷新——否则用户先改单元格、再点
  // “应用 TSV”，会把旧 TSV 文本覆盖回表格（上一步编辑丢失）。
  // 文本框输入时 grid 不变，不会干扰用户正在输入的 TSV；单元格编辑
  // 改 grid 时，文本框跟随当前表格，未应用的旧 TSV 即被覆盖（这正是
  // 要消除的陷阱：文本框始终反映当前表格）。
  useEffect(() => {
    setTsvText(gridToTsv(grid));
  }, [grid]);
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;

  const setCell = (row: number, col: number, text: string): void => {
    const next: Grid = grid.map((r) => [...r]);
    const targetRow = next[row];
    if (targetRow === undefined) {
      return;
    }
    targetRow[col] = parseCellValue(text) as Value;
    onGridChange(next);
  };

  const addRow = (): void => {
    if (rows >= MAX_GRID_ROWS) {
      return;
    }
    onGridChange([...grid, Array.from({ length: cols }, () => null as Value)]);
  };

  const removeRow = (): void => {
    if (rows <= 1) {
      return;
    }
    onGridChange(grid.slice(0, -1));
  };

  const addCol = (): void => {
    if (cols >= MAX_GRID_COLS) {
      return;
    }
    onGridChange(grid.map((row) => [...row, null as Value]));
  };

  const removeCol = (): void => {
    if (cols <= 1) {
      return;
    }
    onGridChange(grid.map((row) => row.slice(0, -1)));
  };

  const applyTsv = (): void => {
    const parsed = parseTsv(tsvText);
    if (parsed.length > MAX_GRID_ROWS || (parsed[0]?.length ?? 0) > MAX_GRID_COLS) {
      setTsvNotice(
        `TSV 超出表格上限（最多 ${MAX_GRID_ROWS} 行 × ${MAX_GRID_COLS} 列），未应用。`,
      );
      return;
    }
    onGridChange(parsed);
    setTsvNotice(
      `已应用 TSV：${parsed.length} 行 × ${parsed[0]?.length ?? 0} 列。`,
    );
  };

  return (
    <section aria-labelledby="grid-heading">
      <h2 id="grid-heading">样本</h2>
      <p>
        输入一张小表格（最多 {MAX_GRID_ROWS} 行 × {MAX_GRID_COLS} 列），请用合成或脱敏数据。
        空单元格表示空白；数字、TRUE/FALSE、错误码（如 #DIV/0!）按原义解析。
      </p>
      <p role="status">
        当前表格：{rows} 行 × {cols} 列。
      </p>
      <div>
        <button type="button" onClick={addRow} disabled={disabled || rows >= MAX_GRID_ROWS}>
          添加一行
        </button>{" "}
        <button type="button" onClick={removeRow} disabled={disabled || rows <= 1}>
          删除最后一行
        </button>{" "}
        <button type="button" onClick={addCol} disabled={disabled || cols >= MAX_GRID_COLS}>
          添加一列
        </button>{" "}
        <button type="button" onClick={removeCol} disabled={disabled || cols <= 1}>
          删除最后一列
        </button>
      </div>
      <table>
        <caption>样本表格（A1 风格地址，行列均为 1 起计）</caption>
        <thead>
          <tr>
            <th scope="col">行</th>
            {Array.from({ length: cols }, (_, col) => (
              <th scope="col" key={col}>
                {indexToColumnLabel(col + 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.map((row, rowIndex) => (
            <tr key={rowIndex}>
              <th scope="row">{rowIndex + 1}</th>
              {row.map((cell, colIndex) => (
                <td key={colIndex}>
                  <input
                    type="text"
                    value={formatValue(cell)}
                    onChange={(event) =>
                      setCell(rowIndex, colIndex, event.target.value)
                    }
                    disabled={disabled}
                    aria-label={`第${rowIndex + 1}行${indexToColumnLabel(colIndex + 1)}列（${indexToColumnLabel(colIndex + 1)}${rowIndex + 1}）`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <h3>粘贴 TSV</h3>
      <label htmlFor="tsv-input">
        TSV 文本（制表符分隔列，换行分隔行；空单元格为空白）
      </label>
      <textarea
        id="tsv-input"
        value={tsvText}
        onChange={(event) => setTsvText(event.target.value)}
        disabled={disabled}
        rows={6}
        spellCheck={false}
      />
      <div>
        <button type="button" onClick={applyTsv} disabled={disabled}>
          应用 TSV
        </button>{" "}
        <button
          type="button"
          onClick={() => setTsvText(gridToTsv(grid))}
          disabled={disabled}
        >
          从当前表格刷新
        </button>
      </div>
      {tsvNotice !== null && <p role="status">{tsvNotice}</p>}
    </section>
  );
}
