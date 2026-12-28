import { RECEIPT_PAPERS, receiptPrintWidthMm } from '@hotelqr/contracts';
import { reportPrintDates } from '../../../api/src/reports/print-dates.js';
import type { Board } from './breakfast.js';

const outcomes = [
  { key: 'RD', label: 'Room Delivery' },
  { key: 'ER', label: 'Showed Up at Restaurant' },
  { key: 'NR', label: 'No Response' },
];
const outcomeKey = outcomes.map(({ key, label }) => key + ': ' + label).join('     |     ');
type Worksheet = Pick<Board, 'day' | 'zone' | 'policy' | 'rights'> & {
  rooms: Pick<Board['rooms'][number], 'number' | 'floor'>[];
};

export function worksheetRoll(paper: string) {
  return paper === '58mm' || paper === '76mm' ? paper : '80mm';
}
type WorksheetPaper = 'a4' | ReturnType<typeof worksheetRoll>;

export async function breakfastWorksheetPdf(data: Worksheet, paper: WorksheetPaper = 'a4') {
  if (!data.rights.reports) throw Error('Breakfast reports permission required.');
  if (!data.rooms.length) throw Error('There are no rooms to include in the worksheet.');

  const { PDFDocument, StandardFonts, grayscale } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const { heightMm, thermal } = RECEIPT_PAPERS[paper];
  const mm = 72 / 25.4;
  const width = RECEIPT_PAPERS[paper].widthMm * mm;
  const printableWidth = receiptPrintWidthMm(paper) * mm;
  const sheetHeight = (heightMm ?? 297) * mm;
  const margin = thermal ? 8 : 32;
  const gap = thermal ? 2 : 9;
  const columns = thermal ? 2 : 3;
  const cardWidth = (printableWidth - 2 * margin - (columns - 1) * gap) / columns;
  const cardHeight = thermal ? 69 : 64;
  const rowGap = thermal ? 3 : 4;
  const headingHeight = thermal ? 107 : 115;
  const footerHeight = thermal ? 26 : margin + 13;
  const rows = thermal
    ? 6
    : Math.floor((sheetHeight - headingHeight - footerHeight + rowGap) / (cardHeight + rowGap));
  const totalRows = Math.ceil(data.rooms.length / columns);
  const pages = Math.ceil(totalRows / rows);
  // Distribute complete rows so the last slip never carries a lone overflow row.
  const boundary = (page: number) => Math.ceil((page * totalRows) / pages) * columns;
  const dates = reportPrintDates({ zone: data.zone, day: data.day });
  const printed = dates[0]![1];
  const date = dates[1]![1];
  const secondary = grayscale(thermal ? 0 : 0.32);
  const label = (text: string) =>
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  pdf.setTitle('Breakfast register worksheet');
  for (let index = 0; index < pages; index++) {
    const rooms = data.rooms.slice(boundary(index), boundary(index + 1));
    const height = thermal
      ? headingHeight +
        Math.ceil(rooms.length / columns) * (cardHeight + rowGap) -
        rowGap +
        footerHeight
      : sheetHeight;
    const page = pdf.addPage([width, height]);
    const time = data.policy.start + ' - ' + data.policy.end;
    if (thermal) {
      const lines = [
        ['Breakfast worksheet', paper === '58mm' ? 13 : 15, true],
        ['Service date: ' + date, 9, true],
        ['Breakfast service: ' + time, 8, false],
        ['Staff: ______________________', 8, false],
        ...outcomes.map(({ key, label }) => [key + ': ' + label, 7.75, true] as const),
        ['Tick one outcome. Write extra quantities.', 7.25, false],
      ] as const;
      let y = height - 15;
      for (const [text, size, strong] of lines) {
        page.drawText(text, { x: margin, y, size, font: strong ? bold : regular });
        y -= 11;
      }
    } else {
      page.drawText('Breakfast register worksheet', {
        x: margin,
        y: height - 49,
        size: 22,
        font: bold,
      });
      page.drawText('Service date: ' + date, { x: margin, y: height - 69, size: 11, font: bold });
      const staffX = width - margin - 154;
      page.drawText('Staff:', { x: staffX, y: height - 69, size: 10, font: regular });
      page.drawLine({
        start: { x: staffX + 28, y: height - 69 },
        end: { x: width - margin, y: height - 69 },
        thickness: 0.6,
      });
      page.drawText(
        'Breakfast service: ' + time + '    |    Tick one outcome. Write extra quantities.',
        {
          x: margin,
          y: height - 85,
          size: 10,
          font: regular,
          color: secondary,
        },
      );
      page.drawText(outcomeKey, { x: margin, y: height - 102, size: 10, font: bold });
    }

    for (const [slot, room] of rooms.entries()) {
      const x = margin + (slot % columns) * (cardWidth + gap);
      const top = height - headingHeight - Math.floor(slot / columns) * (cardHeight + rowGap);
      page.drawRectangle({
        x,
        y: top - cardHeight,
        width: cardWidth,
        height: cardHeight,
        borderWidth: 0.7,
        borderColor: secondary,
      });
      const roomLabel = 'Room ' + (label(room.number) || '?');
      const floor = label(room.floor ?? '');
      const padding = thermal ? 2 : 9;
      const innerWidth = cardWidth - 2 * padding;
      const floorWidth = thermal ? innerWidth : innerWidth * 0.46;
      const roomWidth = floor && !thermal ? innerWidth - floorWidth - 6 : innerWidth;
      const roomFont = thermal ? 9 : 12;
      const roomSize = Math.min(
        roomFont,
        (roomFont * roomWidth) / bold.widthOfTextAtSize(roomLabel, roomFont),
      );
      page.drawText(roomLabel, {
        x: x + padding,
        y: top - (thermal ? 12 : 14),
        size: roomSize,
        font: bold,
      });
      if (floor) {
        const floorSize = thermal ? 6 : 8;
        let floorLabel = /^floor\b/i.test(floor) ? floor : 'Floor ' + floor;
        while (regular.widthOfTextAtSize(floorLabel, floorSize) > floorWidth)
          floorLabel = floorLabel.slice(0, -5).trimEnd() + '...';
        page.drawText(floorLabel, {
          x: thermal
            ? x + padding
            : x + cardWidth - padding - regular.widthOfTextAtSize(floorLabel, floorSize),
          y: top - (thermal ? 22 : 14),
          size: floorSize,
          font: regular,
          color: secondary,
        });
      }
      const markY = top - 32;
      const markWidth = innerWidth / outcomes.length;
      const boxSize = thermal ? (paper === '58mm' ? 7 : 8) : 11;
      const keySize = thermal ? (paper === '58mm' ? 6.5 : 8) : 9;
      for (const [position, { key }] of outcomes.entries()) {
        const markX = x + padding + position * markWidth;
        page.drawRectangle({
          x: markX,
          y: markY - 2,
          width: boxSize,
          height: boxSize,
          borderWidth: 0.7,
          borderColor: secondary,
        });
        page.drawText(key, {
          x: markX + boxSize + (thermal ? 1.1 : 4),
          y: markY,
          size: keySize,
          font: bold,
        });
      }
      for (const [i, service] of ['Extra breakfast', 'Extra protein'].entries()) {
        const size = thermal ? (paper === '58mm' ? 6.6 : 8) : 9;
        const y = top - (thermal ? 48 : 45) - i * (thermal ? 14 : 12);
        page.drawText(service, { x: x + padding, y, size, font: bold });
        page.drawLine({
          start: { x: x + padding + bold.widthOfTextAtSize('Extra breakfast', size) + 3, y: y - 1 },
          end: { x: x + cardWidth - padding - 1, y: y - 1 },
          thickness: 0.7,
          color: secondary,
        });
      }
    }
    page.drawText('Date printed: ' + printed, {
      x: margin,
      y: thermal ? 14 : margin - 3,
      size: 8,
      font: regular,
      color: secondary,
    });
    const footer = 'Page ' + (index + 1) + ' of ' + pages + '  |  ' + data.rooms.length + ' rooms';
    page.drawText(footer, {
      x: thermal ? margin : width - margin - regular.widthOfTextAtSize(footer, 8),
      y: thermal ? 4 : margin - 3,
      size: 8,
      font: regular,
      color: secondary,
    });
  }
  return (await pdf.save()).buffer as ArrayBuffer;
}
