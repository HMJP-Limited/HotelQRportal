import { createFileRoute, redirect } from '@tanstack/react-router';
import { isAuthenticated } from '../lib/auth.js';
import { validateWorkspaceSearch } from '../lib/workspace-scope.js';
import { RunnerPage } from '../features/runner/page.js';
export const Route = createFileRoute('/runner')({
  validateSearch: validateWorkspaceSearch,
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: RunnerPage,
});
