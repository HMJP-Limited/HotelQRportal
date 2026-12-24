import { RECEIPT_PAPERS } from '@hotelqr/contracts';
import { reportPrintDates } from '../../../api/src/reports/print-dates.js';
import type { Board } from './breakfast.js';

const outcomes = ['RD  Room delivery', 'ER  Showed up at restaurant', 'NO RESPONSE'];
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
  const cardHeight = 91;
  const gridTop = height - 119;
  const rows = Math.floor((gridTop - margin - 13 + gap) / (cardHeight + gap));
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
      { x: margin, y: height - 91, size: 10, font: regular, color: secondary },
    );
    for (const [slot, room] of data.rooms
      .slice(index * roomsPerPage, (index + 1) * roomsPerPage)
      .entries()) {
      const x = margin + (slot % columns) * (cardWidth + gap);
      const top = gridTop - Math.floor(slot / columns) * (cardHeight + gap);
      page.drawRectangle({
        x,
        y: top - cardHeight,
        width: cardWidth,
        height: cardHeight,
        borderWidth: 0.7,
        borderColor: secondary,
      });
      const roomLabel = 'Room ' + (label(room.number) || '?');
      const roomSize = Math.min(
        14,
        (14 * (cardWidth - 18)) / bold.widthOfTextAtSize(roomLabel, 14),
      );
      page.drawText(roomLabel, { x: x + 9, y: top - 19, size: roomSize, font: bold });
      const floor = label(room.floor ?? '');
      if (floor) {
        const floorLabel = /^floor\b/i.test(floor) ? floor : 'Floor ' + floor;
        let printedFloor = floorLabel;
        while (regular.widthOfTextAtSize(printedFloor, 8) > cardWidth - 18)
          printedFloor = printedFloor.slice(0, -5).trimEnd() + '...';
        page.drawText(printedFloor, {
          x: x + 9,
          y: top - 30,
          size: 8,
          font: regular,
          color: secondary,
        });
      }
      for (const [position, outcome] of outcomes.entries()) {
        const y = top - 46 - position * 16;
        page.drawRectangle({
          x: x + 9,
          y: y - 2,
          width: 11,
          height: 11,
          borderWidth: 0.7,
          borderColor: secondary,
        });
        page.drawText(outcome, { x: x + 25, y, size: 9, font: regular });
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
