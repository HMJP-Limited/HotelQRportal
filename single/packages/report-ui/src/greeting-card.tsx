import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { GreetingRequest } from './greetings.js';

type Brand = { logo: string; name: string; website: string };
const themes = {
  Evergreen: ['#084b35', '#00271f', '#ffdc91'],
  Midnight: ['#17395f', '#03152a', '#f7d594'],
  Burgundy: ['#792834', '#390f1e', '#ffe2b3'],
} as const;
type Theme = keyof typeof themes;
function wording(k: string) {
  const titles: Record<string, string> = {
    Christmas: 'Merry Christmas',
    'New Year': 'Happy New Year',
    Birthday: 'Happy Birthday',
    Easter: 'Happy Easter',
    Ramadan: 'Ramadan Mubarak',
    'Eid al-Fitr': 'Eid Mubarak',
    'Eid al-Adha': 'Eid Mubarak',
    Custom: 'With appreciation',
    'Staff recognition': 'Thank you',
    'Work anniversary': 'Happy Work Anniversary',
  };
  const headline = titles[k] || k;
  const wish =
    k === 'Christmas'
      ? 'May your table be full, your guests stay a little longer and your hearts be light.'
      : k === 'Birthday'
        ? 'Wishing you a day filled with laughter, good company and the warmth of home.'
        : k === 'Work anniversary' || k === 'Staff recognition'
          ? 'Thank you for the care you bring to our guests and the kindness you show our team.'
          : k === 'Ramadan' || k.startsWith('Eid')
            ? 'May this season bring peace to your home and joy to the moments you share.'
            : 'Wishing you and your loved ones good health, joyful gatherings and beautiful memories.';
  return { headline, wish };
}
async function render(brand: Brand, theme: Theme, headline: string, wish: string) {
  const image = new Image();
  image.src = brand.logo;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2160;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  const [light, dark, gold] = themes[theme];
  const gradient = ctx.createRadialGradient(540, 340, 20, 540, 540, 760);
  gradient.addColorStop(0, light);
  gradient.addColorStop(1, dark);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(35, 35, 1010, 1010);
  ctx.globalAlpha = 0.42;
  ctx.strokeRect(44, 44, 992, 992);
  for (const x of [0, 1080])
    for (const y of [0, 1080]) {
      for (let r = 75; r <= 300; r += 18) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  ctx.globalAlpha = 1;
  function star(x: number, y: number, r: number) {
    ctx.fillStyle = gold;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8,
        l = i % 2 ? r * 0.15 : i % 4 ? r * 0.53 : r;
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    }
    ctx.closePath();
    ctx.fill();
  }
  for (const x of [155, 925]) {
    star(x, 182, 32);
    star(x, 894, 32);
  }
  const ratio = Math.min(375 / image.width, 140 / image.height);
  ctx.drawImage(
    image,
    (1080 - image.width * ratio) / 2,
    154 - (image.height * ratio) / 2,
    image.width * ratio,
    image.height * ratio,
  );
  star(540, 300, 44);
  star(475, 300, 10);
  star(605, 300, 10);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  function block(
    value: string,
    mid: number,
    maxSize: number,
    minSize: number,
    maxLines: number,
    style: string,
    color: string,
  ) {
    if (!value.trim()) throw Error('Enter the headline and message.');
    for (let size = maxSize; size >= minSize; size -= 2) {
      ctx.font = style + ' ' + size + 'px Georgia,serif';
      const words = value.trim().split(/\s+/),
        lines: string[] = [];
      if (words.some((w) => ctx.measureText(w).width > 852)) continue;
      let line = '';
      for (const w of words) {
        if (ctx.measureText(line + ' ' + w).width > 852 && line) {
          lines.push(line);
          line = '';
        }
        line = line ? line + ' ' + w : w;
      }
      lines.push(line);
      if (lines.length > maxLines) continue;
      ctx.fillStyle = color;
      lines.forEach((s, i) =>
        ctx.fillText(s, 540, mid + (i - (lines.length - 1) / 2) * size * 1.15),
      );
      return;
    }
    throw Error('Shorten the text so it fits on the card.');
  }
  block(headline, 468, 104, 52, 2, 'italic', gold);
  block(wish, 720, 43, 30, 4, 'normal', '#fffaf0');
  star(540, 856, 15);
  ctx.beginPath();
  ctx.moveTo(350, 856);
  ctx.lineTo(501, 856);
  ctx.moveTo(579, 856);
  ctx.lineTo(730, 856);
  ctx.stroke();
  ctx.fillStyle = '#fffaf0';
  ctx.font = 'bold 31px Georgia,serif';
  ctx.fillText(brand.name, 540, 916, 690);
  ctx.font = '25px monospace';
  ctx.fillStyle = gold;
  ctx.fillText(brand.website, 540, 965, 660);
  const small = document.createElement('canvas');
  small.width = small.height = 1080;
  const preview = small.getContext('2d')!;
  preview.imageSmoothingQuality = 'high';
  preview.drawImage(canvas, 0, 0, 1080, 1080);
  const encode = (source: HTMLCanvasElement, mime: string) =>
    new Promise<Blob>((resolve, reject) =>
      source.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error('Unable to create card.'))),
        mime,
        0.92,
      ),
    );
  const [png, jpeg] = await Promise.all([encode(canvas, 'image/png'), encode(small, 'image/jpeg')]);
  return { png, jpeg };
}
export function GreetingCard({
  request: ownerApi,
  base,
  occasions,
}: {
  request: GreetingRequest;
  base: string;
  occasions: string[];
}) {
  const brand = useQuery({
    queryKey: ['greeting-card', base],
    queryFn: () => ownerApi<Brand>(base + '/card'),
    gcTime: 0,
  });
  const [occasion, choose] = useState('Christmas'),
    [copy, edit] = useState(wording('Christmas')),
    [theme, style] = useState<Theme>('Evergreen');
  const [result, save] = useState<{ url: string; small: string; file: File }>(),
    [error, note] = useState('');
  useEffect(() => {
    let alive = true,
      url = '',
      small = '';
    save(undefined);
    note('');
    if (!brand.data) return;
    const data = brand.data;
    const timer = setTimeout(() => {
      render(data, theme, copy.headline, copy.wish)
        .then(({ png, jpeg }) => {
          if (!alive) return;
          url = URL.createObjectURL(png);
          small = URL.createObjectURL(jpeg);
          save({
            url,
            small,
            file: new File([jpeg], 'hotel-greeting.jpg', { type: 'image/jpeg' }),
          });
        })
        .catch((e) => {
          if (alive) note(e.message);
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
      if (small) URL.revokeObjectURL(small);
    };
  }, [brand.data, copy, theme]);
  const caption = copy.headline + '\n\n' + copy.wish + '\n\n' + (brand.data?.name || '');
  return (
    <div className="gd-grid">
      <article>
        <h2>WhatsApp greeting card</h2>
        <p>
          Choose a design, then download the image or select WhatsApp from your device’s share menu.
          You choose the recipients.
        </p>
        <label>
          Card occasion
          <select
            value={occasion}
            onChange={(e) => {
              choose(e.target.value);
              edit(wording(e.target.value));
            }}
          >
            {occasions.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Colour
          <select value={theme} onChange={(e) => style(e.target.value as Theme)}>
            {Object.keys(themes).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Headline
          <input
            value={copy.headline}
            maxLength={60}
            onChange={(e) => edit({ ...copy, headline: e.target.value })}
          />
        </label>
        <label>
          Card message
          <textarea
            value={copy.wish}
            rows={5}
            maxLength={195}
            onChange={(e) => edit({ ...copy, wish: e.target.value })}
          />
        </label>
        {result && (
          <>
            <button
              className="gd-ok"
              onClick={() => {
                const link = document.createElement('a');
                link.href = result.url;
                link.download = 'hotel-greeting.png';
                link.click();
              }}
            >
              Download PNG
            </button>
            <button
              onClick={() => {
                const link = document.createElement('a');
                link.href = result.small;
                link.download = result.file.name;
                link.click();
              }}
            >
              WhatsApp JPEG · 1080 px
            </button>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(caption);
                  note('Caption copied.');
                } catch {
                  note('Clipboard unavailable. Copy the text from the fields above.');
                }
              }}
            >
              Copy caption
            </button>
            {navigator.canShare?.({ files: [result.file] }) && (
              <button
                onClick={async () => {
                  try {
                    await navigator.share({ files: [result.file], text: caption });
                  } catch (e) {
                    if ((e as Error).name !== 'AbortError')
                      note('Download the image to share manually.');
                  }
                }}
              >
                Share image
              </button>
            )}
          </>
        )}
        {error && <p role="status">{error}</p>}
      </article>
      <article>
        <h2>Preview · 2160 × 2160</h2>
        {result ? (
          <img alt="Hotel greeting card" style={{ width: '100%' }} src={result.url} />
        ) : (
          <p>{brand.error?.message || (error ? 'Check your message.' : 'Preparing preview…')}</p>
        )}
      </article>
    </div>
  );
}
