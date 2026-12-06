import React, { useState, useMemo, useRef } from 'react';
import {
  Table as TableIcon,
  Save,
  Download,
  FolderOpen,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  DollarSign,
  Percent,
  BarChart2,
  Plus,
  Trash2,
  Calculator,
  RefreshCw,
  Sparkles,
  Star,
  Folder,
  Cloud,
  Lock,
  MessageSquare,
  Undo2,
  Redo2,
  Printer,
  Strikethrough,
  Grid,
  ChevronDown,
  Sigma,
  Filter,
  Link,
  Layers,
  Check,
} from 'lucide-react';
import { fileSystem } from '../../services/fileSystem';
import { sound } from '../../services/sound';

export interface CellData {
  value: string;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  format?: 'currency' | 'percent' | 'number' | 'text';
  bg?: string;
  color?: string;
  fontSize?: string;
}

interface SpreadsheetEditorProps {
  initialData?: {
    fileId?: string;
    title?: string;
    cells?: Record<string, CellData>;
  };
  onNotify?: (msg: string, type?: 'info' | 'success') => void;
}

const COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'];
const DEFAULT_ROW_COUNT = 30;

export const SpreadsheetEditor: React.FC<SpreadsheetEditorProps> = ({ initialData, onNotify }) => {
  const [sheetTitle, setSheetTitle] = useState(initialData?.title || 'Untitled spreadsheet');
  const [fileId, setFileId] = useState<string | undefined>(initialData?.fileId);
  const [cells, setCells] = useState<Record<string, CellData>>(initialData?.cells || {});
  const [selectedCell, setSelectedCell] = useState<string>('A1');
  const [formulaInput, setFormulaInput] = useState<string>('');
  const [rowCount, setRowCount] = useState(DEFAULT_ROW_COUNT);
  const [colList, setColList] = useState<string[]>(COLS);

  const [isSaved, setIsSaved] = useState(true);
  const [isStarred, setIsStarred] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [showChart, setShowChart] = useState(false);
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');
  const [activeSheetTab, setActiveSheetTab] = useState('Sheet1');
  const [sheetTabs, setSheetTabs] = useState(['Sheet1', 'Sheet2']);
  const [openFileDialog, setOpenFileDialog] = useState(false);

  // Parse and evaluate a formula
  const evaluateFormula = (expr: string, visited: Set<string> = new Set()): number | string => {
    if (!expr.startsWith('=')) {
      const num = Number(expr);
      return !isNaN(num) && expr.trim() !== '' ? num : expr;
    }

    const clean = expr.substring(1).trim().toUpperCase();

    // SUM, AVERAGE, MIN, MAX, COUNT, PRODUCT
    const funcMatch = clean.match(/^(SUM|AVERAGE|MIN|MAX|COUNT|PRODUCT)\(([^)]+)\)$/);
    if (funcMatch) {
      const func = funcMatch[1];
      const range = funcMatch[2].trim();
      const vals: number[] = [];

      if (range.includes(':')) {
        const [start, end] = range.split(':');
        const sCol = start.charAt(0);
        const sRow = parseInt(start.substring(1), 10);
        const eCol = end.charAt(0);
        const eRow = parseInt(end.substring(1), 10);

        const colStartIdx = colList.indexOf(sCol);
        const colEndIdx = colList.indexOf(eCol);

        if (colStartIdx >= 0 && colEndIdx >= 0) {
          const minC = Math.min(colStartIdx, colEndIdx);
          const maxC = Math.max(colStartIdx, colEndIdx);
          const minR = Math.min(sRow, eRow);
          const maxR = Math.max(sRow, eRow);

          for (let c = minC; c <= maxC; c++) {
            for (let r = minR; r <= maxR; r++) {
              const cellKey = `${colList[c]}${r}`;
              if (!visited.has(cellKey)) {
                visited.add(cellKey);
                const cellVal = cells[cellKey]?.value || '';
                const evaled = evaluateFormula(cellVal, visited);
                const n = Number(evaled);
                if (!isNaN(n)) vals.push(n);
              }
            }
          }
        }
      } else {
        // comma separated values
        range.split(',').forEach((token) => {
          const t = token.trim();
          const cellVal = cells[t]?.value ?? t;
          const n = Number(evaluateFormula(cellVal, visited));
          if (!isNaN(n)) vals.push(n);
        });
      }

      if (func === 'SUM') return vals.reduce((a, b) => a + b, 0);
      if (func === 'AVERAGE') return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : 0;
      if (func === 'MIN') return vals.length ? Math.min(...vals) : 0;
      if (func === 'MAX') return vals.length ? Math.max(...vals) : 0;
      if (func === 'COUNT') return vals.length;
      if (func === 'PRODUCT') return vals.reduce((a, b) => a * b, 1);
    }

    // Arithmetic expression with cell references (e.g. =B11-B9 or =A1*1.2)
    try {
      const sanitized = clean.replace(/([A-Z]+[0-9]+)/g, (match) => {
        if (visited.has(match)) return '0';
        visited.add(match);
        const cellRaw = cells[match]?.value || '0';
        const evaluated = evaluateFormula(cellRaw, visited);
        const num = Number(evaluated);
        return isNaN(num) ? '0' : String(num);
      });

      if (/^[0-9+\-*/().\s]+$/.test(sanitized)) {
        // eslint-disable-next-line no-eval
        const result = Function(`'use strict'; return (${sanitized})`)();
        return typeof result === 'number' && !isNaN(result) ? Math.round(result * 100) / 100 : '#ERR';
      }
    } catch {
      return '#ERR';
    }

    return expr;
  };

  // Get displayed text for a cell
  const getCellDisplay = (cellKey: string): string => {
    const cell = cells[cellKey];
    if (!cell || cell.value === undefined) return '';

    const evaled = evaluateFormula(cell.value);

    if (cell.format === 'currency') {
      const n = Number(evaled);
      if (!isNaN(n)) {
        return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 });
      }
    }
    if (cell.format === 'percent') {
      const n = Number(evaled);
      if (!isNaN(n)) return `${(n * 100).toFixed(1)}%`;
    }

    return String(evaled);
  };

  const handleCellSelect = (key: string) => {
    sound.playClick();
    setSelectedCell(key);
    setFormulaInput(cells[key]?.value || '');
  };

  const handleCellChange = (key: string, val: string) => {
    setIsSaved(false);
    setCells((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        value: val,
      },
    }));
  };

  const updateSelectedFormat = (changes: Partial<CellData>) => {
    sound.playClick();
    setIsSaved(false);
    setCells((prev) => ({
      ...prev,
      [selectedCell]: {
        ...prev[selectedCell],
        value: prev[selectedCell]?.value || '',
        ...changes,
      },
    }));
  };

  const handleSave = () => {
    sound.playNotification();
    const saved = fileSystem.saveFile({
      id: fileId,
      name: sheetTitle.endsWith('.sheet') || sheetTitle.endsWith('.xlsx') ? sheetTitle : `${sheetTitle}.sheet`,
      type: 'sheet',
      folder: 'Sheets',
      size: `${(Object.keys(cells).length * 0.1 + 1.2).toFixed(1)} KB`,
      content: {
        title: sheetTitle,
        cells,
      },
    });
    setFileId(saved.id);
    setIsSaved(true);
    onNotify?.(`Saved "${saved.name}" to Google Drive / OS Sheets`, 'success');
  };

  const handleExportCSV = () => {
    sound.playClick();
    let csv = '';
    for (let r = 1; r <= 20; r++) {
      const rowVals = colList.slice(0, 8).map((c) => {
        const val = getCellDisplay(`${c}${r}`);
        return `"${val.replace(/"/g, '""')}"`;
      });
      csv += rowVals.join(',') + '\n';
    }
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sheetTitle.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${sheetTitle}.csv`, 'info');
  };

  const loadTemplate = (type: string) => {
    sound.playClick();
    if (type === 'sales') {
      setSheetTitle('Quarterly Sales Budget');
      setCells({
        'A1': { value: 'Global Sales Dashboard', bold: true, fontSize: '16' },
        'A3': { value: 'Region', bold: true, bg: '#0f9d58', color: '#ffffff' },
        'B3': { value: 'Q1', bold: true, align: 'right', bg: '#0f9d58', color: '#ffffff' },
        'C3': { value: 'Q2', bold: true, align: 'right', bg: '#0f9d58', color: '#ffffff' },
        'D3': { value: 'Q3', bold: true, align: 'right', bg: '#0f9d58', color: '#ffffff' },
        'E3': { value: 'Q4', bold: true, align: 'right', bg: '#0f9d58', color: '#ffffff' },
        'F3': { value: 'Total', bold: true, align: 'right', bg: '#0b8043', color: '#ffffff' },

        'A4': { value: 'North America' },
        'B4': { value: '34000', format: 'currency' },
        'C4': { value: '42000', format: 'currency' },
        'D4': { value: '49000', format: 'currency' },
        'E4': { value: '58000', format: 'currency' },
        'F4': { value: '=SUM(B4:E4)', format: 'currency', bold: true },

        'A5': { value: 'Europe & UK' },
        'B5': { value: '28000', format: 'currency' },
        'C5': { value: '31000', format: 'currency' },
        'D5': { value: '37000', format: 'currency' },
        'E5': { value: '44000', format: 'currency' },
        'F5': { value: '=SUM(B5:E5)', format: 'currency', bold: true },

        'A6': { value: 'Asia Pacific' },
        'B6': { value: '22000', format: 'currency' },
        'C6': { value: '29000', format: 'currency' },
        'D6': { value: '36000', format: 'currency' },
        'E6': { value: '48000', format: 'currency' },
        'F6': { value: '=SUM(B6:E6)', format: 'currency', bold: true },

        'A7': { value: 'Latin America' },
        'B7': { value: '11000', format: 'currency' },
        'C7': { value: '14000', format: 'currency' },
        'D7': { value: '18000', format: 'currency' },
        'E7': { value: '23000', format: 'currency' },
        'F7': { value: '=SUM(B7:E7)', format: 'currency', bold: true },

        'A9': { value: 'Grand Total', bold: true },
        'B9': { value: '=SUM(B4:B7)', format: 'currency', bold: true },
        'C9': { value: '=SUM(C4:C7)', format: 'currency', bold: true },
        'D9': { value: '=SUM(D4:D7)', format: 'currency', bold: true },
        'E9': { value: '=SUM(E4:E7)', format: 'currency', bold: true },
        'F9': { value: '=SUM(F4:F7)', format: 'currency', bold: true, bg: '#0b8043', color: '#ffffff' },
      });
      setSelectedCell('A1');
    }
  };

  // Computed aggregate metrics for selected range or entire dataset
  const activeStats = useMemo(() => {
    const numericVals: number[] = [];
    Object.keys(cells).forEach((k) => {
      const v = evaluateFormula(cells[k]?.value || '');
      const n = Number(v);
      if (!isNaN(n) && cells[k]?.value?.trim() !== '') {
        numericVals.push(n);
      }
    });

    const sum = numericVals.reduce((a, b) => a + b, 0);
    const avg = numericVals.length ? Math.round((sum / numericVals.length) * 100) / 100 : 0;
    const count = numericVals.length;
    const min = numericVals.length ? Math.min(...numericVals) : 0;
    const max = numericVals.length ? Math.max(...numericVals) : 0;

    return { sum, avg, count, min, max };
  }, [cells]);

  // Computed data for Chart View
  const chartData = useMemo(() => {
    const items: { label: string; values: number[] }[] = [];
    for (let r = 4; r <= 8; r++) {
      const label = cells[`A${r}`]?.value;
      if (label) {
        const v1 = Number(evaluateFormula(cells[`B${r}`]?.value || '0'));
        const v2 = Number(evaluateFormula(cells[`C${r}`]?.value || '0'));
        const v3 = Number(evaluateFormula(cells[`D${r}`]?.value || '0'));
        const v4 = Number(evaluateFormula(cells[`E${r}`]?.value || '0'));
        items.push({ label, values: [v1 || 0, v2 || 0, v3 || 0, v4 || 0] });
      }
    }
    return items;
  }, [cells]);

  const maxChartVal = useMemo(() => {
    let max = 1;
    chartData.forEach((d) => {
      d.values.forEach((v) => {
        if (v > max) max = v;
      });
    });
    return max;
  }, [chartData]);

  const existingSheets = fileSystem.getFiles().filter((f) => f.type === 'sheet');
  const activeCellObj = cells[selectedCell];

  return (
    <div
      onClick={() => setActiveMenu(null)}
      className="flex flex-col h-full w-full bg-[#f8f9fa] dark:bg-slate-950 text-[#202124] dark:text-slate-100 select-text overflow-hidden font-sans"
    >
      {/* GOOGLE SHEETS TOP NAVIGATION BRAND BAR */}
      <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-slate-900 border-b border-[#dadce0] dark:border-slate-800 text-xs shrink-0 z-30">
        <div className="flex items-center gap-3">
          {/* Authentic Google Sheets Green Icon */}
          <div className="w-9 h-9 rounded-lg bg-[#0f9d58] flex items-center justify-center text-white shadow-sm shrink-0">
            <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
              <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 4h-6.5V5H19v2zM11 5v2H5V5h6zm-6 4h6v3.5H5V9zm8 0H19v3.5h-6V9zm0 5.5H19V18h-6v-3.5zM5 18v-3.5h6V18H5z" />
            </svg>
          </div>

          <div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={sheetTitle}
                onChange={(e) => {
                  setSheetTitle(e.target.value);
                  setIsSaved(false);
                }}
                className="font-medium text-sm text-[#202124] dark:text-slate-100 bg-transparent hover:bg-[#f1f3f4] dark:hover:bg-slate-800 focus:bg-white dark:focus:bg-slate-800 px-2 py-0.5 rounded outline-none border border-transparent focus:border-[#0f9d58] transition-colors w-64"
              />
              <button
                onClick={() => setIsStarred(!isStarred)}
                className={`p-1 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 ${isStarred ? 'text-amber-400' : 'text-slate-400'}`}
                title="Star"
              >
                <Star className={`w-4 h-4 ${isStarred ? 'fill-current' : ''}`} />
              </button>
              <button
                onClick={() => setOpenFileDialog(true)}
                className="p-1 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 text-slate-500"
                title="Move"
              >
                <Folder className="w-4 h-4" />
              </button>
              <span className="text-[11px] text-slate-500 flex items-center gap-1 pl-1">
                <Cloud className="w-3.5 h-3.5 text-slate-400" />
                {isSaved ? 'Saved to Drive' : 'Saving...'}
              </span>
            </div>

            {/* Google Sheets Authentic Dropdown Menus */}
            <div className="flex items-center gap-1 text-[12px] text-[#3c4043] dark:text-slate-300 font-normal relative mt-0.5">
              {[
                'File',
                'Edit',
                'View',
                'Insert',
                'Format',
                'Data',
                'Tools',
                'Extensions',
                'Help',
              ].map((menu) => (
                <div key={menu} className="relative">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMenu(activeMenu === menu ? null : menu);
                    }}
                    className={`px-2 py-0.5 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 transition-colors ${
                      activeMenu === menu ? 'bg-[#e6f4ea] text-[#0f9d58] font-medium' : ''
                    }`}
                  >
                    {menu}
                  </button>

                  {/* Dropdown Popup */}
                  {activeMenu === menu && (
                    <div className="absolute top-full left-0 mt-1 w-56 bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-lg shadow-xl py-1 z-50 text-xs text-[#202124] dark:text-slate-200">
                      {menu === 'File' && (
                        <>
                          <button
                            onClick={() => {
                              setCells({});
                              setSheetTitle('Untitled spreadsheet');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 flex items-center justify-between"
                          >
                            <span>New spreadsheet</span>
                            <span className="text-[10px] text-slate-400">Ctrl+N</span>
                          </button>
                          <button
                            onClick={() => {
                              setOpenFileDialog(true);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Open...
                          </button>
                          <button
                            onClick={() => {
                              loadTemplate('sales');
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 text-[#0f9d58]"
                          >
                            Load Sales Budget Template
                          </button>
                          <button
                            onClick={() => {
                              handleSave();
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 font-semibold text-[#0f9d58]"
                          >
                            Save to Drive
                          </button>
                          <button
                            onClick={() => {
                              handleExportCSV();
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Download (.csv)
                          </button>
                        </>
                      )}

                      {menu === 'Insert' && (
                        <>
                          <button
                            onClick={() => {
                              setShowChart(!showChart);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 font-medium"
                          >
                            Insert Chart
                          </button>
                          <button
                            onClick={() => {
                              const updated = `=SUM(B4:E4)`;
                              setFormulaInput(updated);
                              handleCellChange(selectedCell, updated);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Function: =SUM()
                          </button>
                          <button
                            onClick={() => {
                              const updated = `=AVERAGE(B4:E4)`;
                              setFormulaInput(updated);
                              handleCellChange(selectedCell, updated);
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800"
                          >
                            Function: =AVERAGE()
                          </button>
                        </>
                      )}

                      {menu === 'Format' && (
                        <>
                          <button
                            onClick={() => {
                              updateSelectedFormat({ format: 'currency' });
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 font-mono"
                          >
                            Format: Currency ($)
                          </button>
                          <button
                            onClick={() => {
                              updateSelectedFormat({ format: 'percent' });
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 font-mono"
                          >
                            Format: Percent (%)
                          </button>
                          <button
                            onClick={() => {
                              updateSelectedFormat({ bold: !activeCellObj?.bold });
                              setActiveMenu(null);
                            }}
                            className="w-full text-left px-4 py-1.5 hover:bg-[#f1f3f4] dark:hover:bg-slate-800 font-bold"
                          >
                            Toggle Bold
                          </button>
                        </>
                      )}

                      {(menu === 'Edit' || menu === 'View' || menu === 'Data' || menu === 'Tools' || menu === 'Extensions' || menu === 'Help') && (
                        <div className="px-4 py-2 text-slate-400 text-[11px]">
                          Google Sheets {menu} features active.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Header Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              sound.playClick();
              setShowChart(!showChart);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs transition-colors ${
              showChart ? 'bg-[#0f9d58] text-white font-medium' : 'bg-[#e6f4ea] text-[#0f9d58] hover:bg-[#d2e3d5]'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5" />
            <span>{showChart ? 'Hide Chart' : 'Auto Chart'}</span>
          </button>

          {/* Authentic Google Green Share Button */}
          <button
            onClick={() => {
              sound.playNotification();
              onNotify?.('Share permissions: Link copied to clipboard', 'success');
            }}
            className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#0f9d58] hover:bg-[#0b8043] text-white font-medium text-xs shadow-sm transition-colors"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Share</span>
          </button>
        </div>
      </div>

      {/* GOOGLE SHEETS SECONDARY TOOLBAR */}
      <div className="flex flex-wrap items-center gap-1 px-4 py-1 bg-[#edf2fa] dark:bg-slate-900 border-b border-[#dadce0] dark:border-slate-800 text-xs shrink-0 z-20">
        <button
          onClick={() => updateSelectedFormat({ format: activeCellObj?.format === 'currency' ? 'text' : 'currency' })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 font-semibold font-mono ${
            activeCellObj?.format === 'currency' ? 'bg-[#e6f4ea] text-[#0f9d58]' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Format as currency ($)"
        >
          <DollarSign className="w-4 h-4" />
        </button>
        <button
          onClick={() => updateSelectedFormat({ format: activeCellObj?.format === 'percent' ? 'text' : 'percent' })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 font-semibold font-mono ${
            activeCellObj?.format === 'percent' ? 'bg-[#e6f4ea] text-[#0f9d58]' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Format as percent (%)"
        >
          <Percent className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Styles: Bold, Italic, Strikethrough, Text color */}
        <button
          onClick={() => updateSelectedFormat({ bold: !activeCellObj?.bold })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 font-bold ${
            activeCellObj?.bold ? 'bg-[#e2e7f0] dark:bg-slate-700 text-black dark:text-white' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Bold (Ctrl+B)"
        >
          <Bold className="w-4 h-4" />
        </button>
        <button
          onClick={() => updateSelectedFormat({ italic: !activeCellObj?.italic })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 italic ${
            activeCellObj?.italic ? 'bg-[#e2e7f0] dark:bg-slate-700 text-black dark:text-white' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Italic (Ctrl+I)"
        >
          <Italic className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Alignments */}
        <button
          onClick={() => updateSelectedFormat({ align: 'left' })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 ${
            activeCellObj?.align === 'left' ? 'bg-[#e2e7f0] dark:bg-slate-700' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Align Left"
        >
          <AlignLeft className="w-4 h-4" />
        </button>
        <button
          onClick={() => updateSelectedFormat({ align: 'center' })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 ${
            activeCellObj?.align === 'center' ? 'bg-[#e2e7f0] dark:bg-slate-700' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Align Center"
        >
          <AlignCenter className="w-4 h-4" />
        </button>
        <button
          onClick={() => updateSelectedFormat({ align: 'right' })}
          className={`p-1.5 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 ${
            activeCellObj?.align === 'right' ? 'bg-[#e2e7f0] dark:bg-slate-700' : 'text-slate-700 dark:text-slate-300'
          }`}
          title="Align Right"
        >
          <AlignRight className="w-4 h-4" />
        </button>

        <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

        {/* Functions Helper Shortcuts */}
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-slate-500 font-medium">Functions:</span>
          {['=SUM(', '=AVERAGE(', '=MIN(', '=MAX('].map((fn) => (
            <button
              key={fn}
              onClick={() => {
                sound.playClick();
                const updated = `${fn}B4:E4)`;
                setFormulaInput(updated);
                handleCellChange(selectedCell, updated);
              }}
              className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 hover:bg-[#e6f4ea] border border-[#dadce0] dark:border-slate-700 text-[11px] font-mono text-[#0f9d58] transition-colors"
            >
              {fn.replace('(', '')}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setRowCount((r) => r + 10)}
            className="flex items-center gap-1 text-[11px] text-[#0f9d58] font-medium hover:underline px-2 py-0.5"
          >
            <Plus className="w-3 h-3" /> Add 10 rows
          </button>
        </div>
      </div>

      {/* FORMULA BAR (Name Box + fx Input) */}
      <div className="flex items-center gap-2 px-4 py-1.5 bg-white dark:bg-slate-950 border-b border-[#dadce0] dark:border-slate-800 text-xs shrink-0">
        <div className="w-14 px-2 py-1 bg-[#f8f9fa] dark:bg-slate-900 border border-[#dadce0] dark:border-slate-700 rounded text-center font-mono font-bold text-[#0f9d58] text-xs shadow-xs">
          {selectedCell}
        </div>
        <div className="text-[#0f9d58] font-serif italic text-base font-bold select-none px-1">
          fx
        </div>
        <input
          type="text"
          value={formulaInput}
          onChange={(e) => {
            setFormulaInput(e.target.value);
            handleCellChange(selectedCell, e.target.value);
          }}
          placeholder="Enter text, number, or formula (e.g. =SUM(B4:E4) or =B11-B9)"
          className="flex-1 bg-white dark:bg-slate-900 border border-[#dadce0] dark:border-slate-700 focus:border-[#0f9d58] rounded px-3 py-1 text-[#202124] dark:text-slate-100 font-mono text-xs outline-none shadow-xs"
        />
        <div className="text-slate-500 font-mono text-[11px] px-2 shrink-0">
          Result: <span className="text-[#0f9d58] font-bold">{getCellDisplay(selectedCell) || '—'}</span>
        </div>
      </div>

      {/* SPREADSHEET GRID & CHART CANVAS */}
      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-auto bg-white dark:bg-slate-950">
          <table className="w-full border-collapse text-xs table-fixed">
            <thead>
              <tr className="bg-[#f8f9fa] dark:bg-slate-900 text-[#5f6368] dark:text-slate-400 sticky top-0 z-10 border-b border-[#dadce0] dark:border-slate-800">
                <th className="w-10 p-1 text-center font-mono text-[10px] border-r border-[#dadce0] dark:border-slate-800 bg-[#f8f9fa] dark:bg-slate-900">
                  #
                </th>
                {colList.map((col) => (
                  <th
                    key={col}
                    className="w-28 p-1.5 text-center font-mono text-[11px] font-semibold border-r border-[#dadce0] dark:border-slate-800 bg-[#f8f9fa] dark:bg-slate-900"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rowCount }, (_, rIdx) => {
                const rowNum = rIdx + 1;
                return (
                  <tr key={rowNum} className="hover:bg-[#f1f3f4]/60 dark:hover:bg-slate-800/40 border-b border-[#e2e8f0] dark:border-slate-800/60">
                    <td className="w-10 text-center font-mono text-[10px] text-[#5f6368] dark:text-slate-500 bg-[#f8f9fa] dark:bg-slate-900 border-r border-[#dadce0] dark:border-slate-800 select-none">
                      {rowNum}
                    </td>

                    {colList.map((col) => {
                      const key = `${col}${rowNum}`;
                      const cellData = cells[key];
                      const isSelected = selectedCell === key;
                      const displayVal = getCellDisplay(key);

                      return (
                        <td
                          key={key}
                          onClick={() => handleCellSelect(key)}
                          style={{
                            backgroundColor: cellData?.bg,
                            color: cellData?.color,
                          }}
                          className={`p-1 px-2 border-r border-[#e2e8f0] dark:border-slate-800 truncate select-text cursor-cell transition-all font-mono text-xs ${
                            isSelected
                              ? 'ring-2 ring-[#0f9d58] bg-[#e6f4ea] dark:bg-emerald-950/40 z-10 font-medium text-[#0f9d58] dark:text-emerald-300'
                              : 'text-[#202124] dark:text-slate-300'
                          } ${cellData?.bold ? 'font-bold' : 'font-normal'} ${
                            cellData?.italic ? 'italic' : ''
                          } ${
                            cellData?.align === 'right'
                              ? 'text-right'
                              : cellData?.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                          }`}
                        >
                          {isSelected ? (
                            <input
                              type="text"
                              value={cellData?.value ?? ''}
                              onChange={(e) => {
                                handleCellChange(key, e.target.value);
                                setFormulaInput(e.target.value);
                              }}
                              className="w-full bg-transparent outline-none border-none p-0 m-0 font-inherit text-inherit"
                              autoFocus
                            />
                          ) : (
                            displayVal
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Live Chart Visualizer Sidebar */}
        {showChart && (
          <div className="w-96 bg-white dark:bg-slate-950 border-l border-[#dadce0] dark:border-slate-800 flex flex-col p-4 overflow-y-auto shrink-0 shadow-xl">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-[#dadce0] dark:border-slate-800">
              <div className="flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-[#0f9d58]" />
                <h3 className="text-xs font-bold text-[#202124] dark:text-slate-100">Chart Editor</h3>
              </div>
              <div className="flex items-center gap-1 bg-[#f1f3f4] dark:bg-slate-900 p-0.5 rounded border border-[#dadce0] dark:border-slate-800">
                <button
                  onClick={() => setChartType('bar')}
                  className={`px-2.5 py-0.5 text-[10px] font-medium rounded ${chartType === 'bar' ? 'bg-[#0f9d58] text-white' : 'text-slate-500'}`}
                >
                  Bar
                </button>
                <button
                  onClick={() => setChartType('line')}
                  className={`px-2.5 py-0.5 text-[10px] font-medium rounded ${chartType === 'line' ? 'bg-[#0f9d58] text-white' : 'text-slate-500'}`}
                >
                  Trend
                </button>
              </div>
            </div>

            {chartData.length === 0 ? (
              <div className="text-xs text-slate-500 py-12 text-center">
                Enter categories in column A and values in B-E to generate chart.
              </div>
            ) : (
              <div className="space-y-4">
                {chartData.map((d, idx) => (
                  <div key={idx} className="bg-[#f8f9fa] dark:bg-slate-900 border border-[#dadce0] dark:border-slate-800 rounded-lg p-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#202124] dark:text-slate-200 mb-2">
                      <span className="truncate">{d.label}</span>
                      <span className="font-mono text-[#0f9d58] text-[11px]">
                        ${d.values.reduce((a, b) => a + b, 0).toLocaleString()}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 items-end h-24 pt-2 border-b border-[#dadce0] dark:border-slate-800 pb-1">
                      {d.values.map((v, qIdx) => {
                        const pct = Math.max(10, Math.min(100, (v / maxChartVal) * 100));
                        return (
                          <div key={qIdx} className="flex flex-col items-center h-full justify-end">
                            <div
                              style={{ height: `${pct}%` }}
                              className={`w-full rounded-t transition-all ${
                                qIdx === 0
                                  ? 'bg-[#4285f4]'
                                  : qIdx === 1
                                  ? 'bg-[#ea4335]'
                                  : qIdx === 2
                                  ? 'bg-[#fbbc04]'
                                  : 'bg-[#34a853]'
                              }`}
                            />
                            <span className="text-[9px] text-slate-500 font-mono mt-1">Q{qIdx + 1}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* BOTTOM SHEET TABS BAR */}
      <div className="flex items-center justify-between px-3 py-1 bg-[#f8f9fa] dark:bg-slate-900 border-t border-[#dadce0] dark:border-slate-800 text-xs shrink-0">
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              const newName = `Sheet${sheetTabs.length + 1}`;
              setSheetTabs([...sheetTabs, newName]);
              setActiveSheetTab(newName);
            }}
            className="p-1 rounded hover:bg-[#e2e7f0] dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400"
            title="Add sheet"
          >
            <Plus className="w-4 h-4 text-[#0f9d58]" />
          </button>
          <div className="h-4 w-[1px] bg-[#dadce0] dark:bg-slate-800 mx-1" />

          {sheetTabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveSheetTab(tab)}
              className={`px-3 py-1 rounded-t border-t border-x text-xs font-medium transition-colors ${
                activeSheetTab === tab
                  ? 'bg-white dark:bg-slate-950 border-[#dadce0] dark:border-slate-800 text-[#0f9d58] font-semibold border-b-2 border-b-[#0f9d58]'
                  : 'bg-transparent border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Aggregate Stats Summary Bar */}
        <div className="flex items-center gap-4 text-[11px] font-mono text-slate-600 dark:text-slate-400">
          <span>SUM: <strong className="text-[#0f9d58] font-bold">${activeStats.sum.toLocaleString()}</strong></span>
          <span>AVG: <strong className="text-slate-700 dark:text-slate-300">${activeStats.avg.toLocaleString()}</strong></span>
          <span>COUNT: <strong className="text-slate-700 dark:text-slate-300">{activeStats.count}</strong></span>
        </div>
      </div>

      {/* Open File Modal */}
      {openFileDialog && (
        <div className="absolute inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-5 w-96 shadow-2xl">
            <h3 className="text-sm font-semibold text-[#202124] dark:text-slate-100 mb-3">Open Google Sheet</h3>
            <div className="max-h-60 overflow-y-auto space-y-1 mb-4">
              {existingSheets.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">No saved Google Sheets found</div>
              ) : (
                existingSheets.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setFileId(item.id);
                      setSheetTitle(item.name);
                      if (item.content?.cells) {
                        setCells(item.content.cells);
                        setSelectedCell('A1');
                      }
                      setOpenFileDialog(false);
                      onNotify?.(`Loaded "${item.name}"`, 'info');
                    }}
                    className="w-full text-left px-3 py-2 rounded hover:bg-[#f1f3f4] dark:hover:bg-slate-800 text-xs flex items-center justify-between transition-colors"
                  >
                    <span className="text-[#202124] dark:text-slate-200 font-medium truncate">{item.name}</span>
                    <span className="text-slate-400 text-[11px] font-mono">{item.updatedAt}</span>
                  </button>
                ))
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setOpenFileDialog(false)}
                className="px-4 py-1.5 rounded bg-[#f1f3f4] dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
