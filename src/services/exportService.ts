import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { escapeCsvCell } from '../utils/format';

export interface ExportTablePayload {
  title: string;
  subtitle: string;
  fileNameBase: string;
  columns: string[];
  rows: (string | number)[][];
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAsCsv(payload: ExportTablePayload): void {
  const headerLine = payload.columns.map(escapeCsvCell).join(',');
  const dataLines = payload.rows.map((row) => row.map(escapeCsvCell).join(','));
  const csvContent = [headerLine, ...dataLines].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `${payload.fileNameBase}.csv`);
}

export function exportAsExcel(payload: ExportTablePayload): void {
  const sheetData = [payload.columns, ...payload.rows];
  const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, payload.title.slice(0, 31));
  const arrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `${payload.fileNameBase}.xlsx`);
}

export function exportAsPdf(payload: ExportTablePayload): void {
  const doc = new jsPDF({ orientation: payload.columns.length > 6 ? 'landscape' : 'portrait' });

  doc.setFontSize(16);
  doc.setTextColor(23, 32, 51);
  doc.text('BILLWISE AI', 14, 16);

  doc.setFontSize(12);
  doc.setTextColor(99, 91, 255);
  doc.text(payload.title, 14, 24);

  doc.setFontSize(9);
  doc.setTextColor(115, 123, 140);
  doc.text(`${payload.subtitle} · Demonstration data export`, 14, 30);

  autoTable(doc, {
    startY: 36,
    head: [payload.columns],
    body: payload.rows.map((row) => row.map((cell) => String(cell))),
    styles: {
      fontSize: 8.5,
      cellPadding: 3,
      textColor: [23, 32, 51],
    },
    headStyles: {
      fillColor: [99, 91, 255],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [247, 248, 252],
    },
  });

  doc.save(`${payload.fileNameBase}.pdf`);
}
