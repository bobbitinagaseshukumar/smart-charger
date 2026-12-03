/**
 * Lightweight zero-dependency PDF 1.4 report generator for SMART SWITCH analytics & charging exports.
 * Renders header metadata, summary KPIs, vector bar chart, and session tables as standards-compliant PDF bytes.
 */
function sanitizePdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export interface PdfReportSectionInput {
  title: string;
  generatedAt: string;
  timezone: string;
  userLabel: string;
  dateRangeLabel: string;
  deviceLabel: string;
  summaryLines: string[];
  chartBars: Array<{ label: string; value: number; unitLabel: string }>;
  tableHeaders: string[];
  tableRows: string[][];
  disclaimer: string;
}

export function buildPdfReportBuffer(input: PdfReportSectionInput): Buffer {
  const ops: string[] = [];
  let y = 760;

  const drawText = (x: number, yPos: number, size: number, text: string, bold = false) => {
    const font = bold ? '/F2' : '/F1';
    ops.push(`BT ${font} ${size} Tf ${x} ${yPos} Td (${sanitizePdfText(text)}) Tj ET`);
  };

  // Header bar
  ops.push('0.08 0.35 0.65 rg 40 742 532 34 re f');
  ops.push('1 1 1 rg');
  drawText(52, 755, 14, `SMART SWITCH — ${input.title}`, true);
  ops.push('0.12 0.14 0.18 rg');
  y = 720;

  drawText(40, y, 9, `Account: ${input.userLabel} | Device: ${input.deviceLabel}`);
  y -= 14;
  drawText(40, y, 9, `Period: ${input.dateRangeLabel} | Timezone: ${input.timezone} | Generated: ${input.generatedAt}`);
  y -= 20;

  drawText(40, y, 11, 'Summary', true);
  y -= 14;
  for (const line of input.summaryLines.slice(0, 6)) {
    drawText(48, y, 9, line);
    y -= 13;
  }

  // Vector bar chart if data exists
  if (input.chartBars.length > 0) {
    y -= 8;
    drawText(40, y, 11, 'Activity Chart (Recorded Data)', true);
    y -= 14;
    const maxVal = Math.max(1, ...input.chartBars.map((b) => b.value));
    for (const bar of input.chartBars.slice(0, 8)) {
      const width = Math.max(2, Math.round((bar.value / maxVal) * 240));
      drawText(48, y, 8, bar.label.slice(0, 18));
      ops.push(`0.16 0.52 0.85 rg 175 ${y - 2} ${width} 9 re f 0.12 0.14 0.18 rg`);
      drawText(425, y, 8, bar.unitLabel);
      y -= 14;
    }
  }

  // Session table
  y -= 10;
  drawText(40, y, 11, 'Session / Activity Records', true);
  y -= 14;
  drawText(40, y, 8, input.tableHeaders.join('  |  ').slice(0, 105), true);
  y -= 12;
  ops.push('0.80 0.82 0.86 RG 40 ' + (y + 6) + ' m 572 ' + (y + 6) + ' l S');

  const maxRows = Math.max(1, Math.floor((y - 60) / 12));
  for (const row of input.tableRows.slice(0, maxRows)) {
    drawText(40, y, 8, row.join('  |  ').slice(0, 105));
    y -= 12;
  }

  drawText(40, 36, 8, input.disclaimer.slice(0, 110));

  const streamContent = ops.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}
