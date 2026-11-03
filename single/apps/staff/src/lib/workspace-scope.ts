import { useRouterState } from '@tanstack/react-router';
import { useEffect } from 'react';
export interface WorkspaceScope {
  pathname: string;
  propertyId?: string;
  propertyName?: string;
  outletId?: string;
  outletName?: string;
}
export function useWorkspaceScope(scope: Omit<WorkspaceScope, 'pathname'>) {
  const { propertyId, propertyName, outletId, outletName } = scope;
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent<WorkspaceScope>('hotelqr:workspace-scope', {
        detail: {
          pathname,
          propertyId,
          propertyName,
          outletId,
          outletName,
        },
      }),
    );
  }, [pathname, propertyId, propertyName, outletId, outletName]);
}

export function validateWorkspaceSearch(search: Record<string, unknown>): { outletId?: string } {
  return {
    outletId:
      typeof search.outletId === 'string' && search.outletId.length <= 128
        ? search.outletId
        : undefined,
  };
}
