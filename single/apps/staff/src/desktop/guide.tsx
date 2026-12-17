import { useEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronLeft, ChevronRight, Lightbulb, Search, X } from 'lucide-react';
import type { StaffPage } from '../lib/staff-navigation.js';
import { guideTopics, type Topic } from './guide-topics.js';
import './guide.css';

interface GuideProps {
  pages?: readonly StaffPage[];
  incoming?: boolean;
  trigger?: Ref<HTMLButtonElement>;
}

export function PosGuide({ pages, incoming, trigger }: GuideProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.key !== 'F1' ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.repeat ||
        document.querySelector('dialog[open]')
      )
        return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className={pages ? 'pos-guide-trigger' : 'pos-guide-trigger pos-guide-login'}
        aria-label="Guide"
        title="Open the staff guide (F1)"
        aria-keyshortcuts="F1"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <BookOpen size={18} />
        <span>{pages ? 'Guide' : 'Sign-in guide'}</span>
        <kbd>F1</kbd>
      </button>
      {open &&
        createPortal(
          <GuidePage topics={guideTopics(pages, incoming)} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

function GuidePage({ topics, close }: { topics: Topic[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const article = useRef<HTMLElement>(null);
  const list = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selected, select] = useState('');
  const terms = query.trim().toLowerCase().split(/\s+/);
  const matches = topics.filter((topic) => {
    const text = [topic.title, topic.key, topic.keywords, ...topic.steps.flat(), topic.tip]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const index = Math.max(
    0,
    matches.findIndex((t) => t.title === selected),
  );
  const topic = matches[index];
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    search.current?.focus();
    return () => element.close();
  }, []);
  useEffect(() => {
    article.current?.scrollTo(0, 0);
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [topic?.title, query]);
  return (
    <dialog ref={dialog} className="pos-guide" aria-labelledby="pos-guide-title" onCancel={close}>
      <header>
        <span className="guide-logo">
          <BookOpen size={22} />
        </span>
        <h2 id="pos-guide-title">Staff guide</h2>
        <button type="button" className="guide-close" aria-label="Close guide" onClick={close}>
          <X size={21} />
        </button>
      </header>
      <div className="guide-layout">
        <aside>
          <label>
            <Search size={18} />
            <input
              ref={search}
              type="search"
              aria-label="Search instructions"
              placeholder="Search instructions"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                select('');
              }}
            />
          </label>
          <nav ref={list} aria-label="Guide topics">
            {matches.map(({ title, icon: Icon, key }, i) => (
              <button
                type="button"
                key={title}
                aria-current={i === index ? 'page' : undefined}
                onClick={() => select(title)}
              >
                <Icon size={18} />
                {title}
                {key && <kbd>{key}</kbd>}
              </button>
            ))}
          </nav>
        </aside>
        {topic ? (
          <section className="guide-reader">
            <article ref={article} tabIndex={0} aria-labelledby="guide-topic">
              <div className="guide-eyebrow">
                {query.trim() ? 'Result' : 'Topic'} {index + 1} of {matches.length}
              </div>
              <h3 id="guide-topic" aria-live="polite">
                {topic.title}
              </h3>
              <ol>
                {topic.steps.map(([action, detail], i) => (
                  <li key={action}>
                    <span aria-hidden="true">{i + 1}</span>
                    <div>
                      <strong>{action}</strong>
                      <p>{detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="guide-tip">
                <Lightbulb size={20} />
                {topic.tip}
              </div>
            </article>
            <footer>
              <button
                type="button"
                disabled={!index}
                onClick={() => select(matches[index - 1]!.title)}
              >
                <ChevronLeft size={17} />
                Previous
              </button>
              {index + 1 < matches.length ? (
                <button type="button" onClick={() => select(matches[index + 1]!.title)}>
                  Next topic
                  <ChevronRight size={17} />
                </button>
              ) : (
                <button type="button" onClick={close}>
                  Done
                </button>
              )}
            </footer>
          </section>
        ) : (
          <div className="guide-empty" role="status">
            <h3>No matching instructions</h3>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                search.current?.focus();
              }}
            >
              Show all topics
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
