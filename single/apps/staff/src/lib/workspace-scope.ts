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
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent<WorkspaceScope>('hotelqr:workspace-scope', {
        detail: {
          pathname: window.location.pathname,
          propertyId,
          propertyName,
          outletId,
          outletName,
        },
      }),
    );
  }, [propertyId, propertyName, outletId, outletName]);
}
