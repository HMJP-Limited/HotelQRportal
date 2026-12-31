import { GuideLibrary } from '../../packages/report-ui/src/guides';
import { createRoot } from 'react-dom/client';
import { People } from '../../packages/report-ui/src/people';

// Isolated browser fixture. No request leaves this page.
declare global {
  interface Window {
    library?: boolean;
    fixture: unknown;
    guideBytes?: string;
  }
}
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  if (init?.body) throw new Error('Guide fixtures are read only');
  return (
    url.endsWith('/guides/payroll-settlement') ? { content: window.guideBytes } : window.fixture
  ) as T;
}
createRoot(document.getElementById('app')!).render(
  window.library ? (
    <GuideLibrary api={api} property="qa" />
  ) : (
    <People admin property="qa" api={api} />
  ),
);
