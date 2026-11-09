import { createContext, useContext, type FormEvent } from 'react';
import type { useMutation, useQuery } from '@tanstack/react-query';
import type { PropertyIntegrationConfig, FirsProviderConfigInput } from '@hotelqr/contracts';
import type { Property, FinancialArchive } from './types.js';
export type MutationInput = {
  path: string;
  body?: unknown;
  method?: string;
  mergeIntegration?: boolean;
};
type Query<T> = ReturnType<typeof useQuery<T>>;
export interface WorkspaceData {
  propertyId: string;
  currentProperty: Property;
  financialArchives: Query<FinancialArchive[]>;
  integrationConfig: Query<PropertyIntegrationConfig>;
  firsConfig: Query<FirsProviderConfigInput>;
  mutate: ReturnType<typeof useMutation<unknown, Error, MutationInput>>;
  savedVersion: number;
  setDirty: (dirty: boolean) => void;
  submit: (handler: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => void;
}
export const WorkspaceContext = createContext<WorkspaceData | null>(null);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('Administration workspace is unavailable');
  return context;
}
