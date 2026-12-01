import { useEffect, useRef, useState } from 'react';
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

/** Render the downloaded PDF bytes directly; no separate HTML imitation or remote viewer. */
export function ReceiptPdfPreview({ blob, label }: { blob: Blob; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState('Preparing print preview…');
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let document: PDFDocumentProxy | undefined;
    let task: ReturnType<typeof getDocument> | undefined;
    let generation = 0;
    let lastWidth = 0;
    let timer: ReturnType<typeof setTimeout>;
    let renders: RenderTask[] = [];
    element.replaceChildren();
    setMessage('Preparing print preview…');
    async function render() {
      if (!document || disposed) return;
      const availableWidth = Math.floor(element!.clientWidth);
      if (availableWidth < 1 || availableWidth === lastWidth) return;
      lastWidth = availableWidth;
      const pass = ++generation;
      renders.forEach((running) => running.cancel());
      renders = [];
      element!.replaceChildren();
      try {
        for (let number = 1; number <= document.numPages; number++) {
          const page = await document.getPage(number);
          if (disposed || generation !== pass) return;
          const natural = page.getViewport({ scale: 1 });
          const cssWidth = Math.min(availableWidth, natural.width * (96 / 72));
          const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
          const viewport = page.getViewport({ scale: (cssWidth / natural.width) * pixelRatio });
          const canvas = window.document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          canvas.style.width = `${cssWidth}px`;
          canvas.style.height = `${viewport.height / pixelRatio}px`;
          canvas.style.maxWidth = '100%';
          canvas.style.display = 'block';
          canvas.style.margin = '0 auto 16px';
          canvas.setAttribute('role', 'img');
          canvas.setAttribute(
            'aria-label',
            `${label}, page ${number} of ${document.numPages}. Download the PDF for selectable text.`,
          );
          element!.append(canvas);
          const rendering = page.render({ canvas, viewport, background: '#ffffff' });
          renders.push(rendering);
          await rendering.promise;
        }
        if (!disposed && pass === generation)
          setMessage(
            `${document.numPages} ${document.numPages === 1 ? 'page' : 'pages'} · exact PDF preview`,
          );
      } catch (error) {
        if (
          !disposed &&
          pass === generation &&
          !(error instanceof Error && error.name === 'RenderingCancelledException')
        ) {
          console.warn('Receipt preview rendering failed', error);
          setMessage('Preview could not be displayed. Download the sample PDF to inspect it.');
        }
      }
    }
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void render(), 80);
    });
    observer.observe(element);
    void (async () => {
      try {
        const bytes = await blob.arrayBuffer();
        if (disposed) return;
        task = getDocument({ data: new Uint8Array(bytes), useWasm: false, disableFontFace: true });
        document = await task.promise;
        if (disposed) return;
        await render();
      } catch {
        if (!disposed)
          setMessage('Preview could not be displayed. Download the sample PDF to inspect it.');
      }
    })();
    return () => {
      disposed = true;
      ++generation;
      observer.disconnect();
      clearTimeout(timer);
      renders.forEach((running) => running.cancel());
      void task?.destroy();
    };
  }, [blob, label]);
  return (
    <div className="receipt-pdf-preview">
      <p className="receipt-pdf-preview__status" role="status">
        {message}
      </p>
      <div ref={host} aria-label={label} />
    </div>
  );
}
