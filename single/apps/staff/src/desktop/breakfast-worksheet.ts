import { RECEIPT_PAPERS } from '@hotelqr/contracts';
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

export async function breakfastWorksheetPdf(data: Worksheet) {
  if (!data.rights.reports) throw Error('Breakfast reports permission required.');
  if (!data.rooms.length) throw Error('There are no rooms to include in the worksheet.');

  const { PDFDocument, StandardFonts, grayscale } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const { widthMm, heightMm } = RECEIPT_PAPERS.a4;
  const width = (widthMm * 72) / 25.4;
  const height = (heightMm * 72) / 25.4;
  const margin = 32;
  const gap = 9;
  const columns = 3;
  const cardWidth = (width - 2 * margin - 2 * gap) / columns;
  const cardHeight = 41;
  const rowGap = 4;
  const gridTop = height - 115;
  const rows = Math.floor((gridTop - margin - 13 + rowGap) / (cardHeight + rowGap));
  const roomsPerPage = rows * columns;
  const pages = Math.ceil(data.rooms.length / roomsPerPage);
  const dates = reportPrintDates({ zone: data.zone, day: data.day });
  const printed = dates[0]![1];
  const date = dates[1]![1];
  const secondary = grayscale(0.32);
  const label = (text: string) =>
    text
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^ -~]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  pdf.setTitle('Breakfast register worksheet');
  for (let index = 0; index < pages; index++) {
    const page = pdf.addPage([width, height]);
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
      'Breakfast service: ' +
        data.policy.start +
        ' - ' +
        data.policy.end +
        '    |    Tick one outcome per room.',
      { x: margin, y: height - 85, size: 10, font: regular, color: secondary },
    );
    page.drawText(outcomeKey, { x: margin, y: height - 102, size: 10, font: bold });
    for (const [slot, room] of data.rooms
      .slice(index * roomsPerPage, (index + 1) * roomsPerPage)
      .entries()) {
      const x = margin + (slot % columns) * (cardWidth + gap);
      const top = gridTop - Math.floor(slot / columns) * (cardHeight + rowGap);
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
      const padding = 9;
      const innerWidth = cardWidth - 2 * padding;
      const floorWidth = innerWidth * 0.46;
      const roomWidth = floor ? innerWidth - floorWidth - 6 : innerWidth;
      const roomSize = Math.min(12, (12 * roomWidth) / bold.widthOfTextAtSize(roomLabel, 12));
      page.drawText(roomLabel, { x: x + padding, y: top - 14, size: roomSize, font: bold });
      if (floor) {
        let floorLabel = /^floor\b/i.test(floor) ? floor : 'Floor ' + floor;
        while (regular.widthOfTextAtSize(floorLabel, 8) > floorWidth)
          floorLabel = floorLabel.slice(0, -5).trimEnd() + '...';
        page.drawText(floorLabel, {
          x: x + cardWidth - padding - regular.widthOfTextAtSize(floorLabel, 8),
          y: top - 14,
          size: 8,
          font: regular,
          color: secondary,
        });
      }
      const markY = top - 32;
      const markWidth = innerWidth / outcomes.length;
      for (const [position, { key }] of outcomes.entries()) {
        const markX = x + padding + position * markWidth;
        page.drawRectangle({
          x: markX,
          y: markY - 2,
          width: 11,
          height: 11,
          borderWidth: 0.7,
          borderColor: secondary,
        });
        page.drawText(key, { x: markX + 15, y: markY, size: 9, font: bold });
      }
    }
    page.drawText('Date printed: ' + printed, {
      x: margin,
      y: margin - 3,
      size: 8,
      font: regular,
      color: secondary,
    });
    const footer = 'Page ' + (index + 1) + ' of ' + pages + '  |  ' + data.rooms.length + ' rooms';
    page.drawText(footer, {
      x: width - margin - regular.widthOfTextAtSize(footer, 8),
      y: margin - 3,
      size: 8,
      font: regular,
      color: secondary,
    });
  }
  return (await pdf.save()).buffer as ArrayBuffer;
}
