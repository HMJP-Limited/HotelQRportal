import { createContext, useContext, type FormEvent } from 'react';
import type { useMutation, useQuery } from '@tanstack/react-query';
import type { PropertyIntegrationConfig, FirsProviderConfigInput } from '@hotelqr/contracts';
import type {
  Property,
  Outlet,
  MenuItem,
  MenuCategory,
  OutletMenuItem,
  Room,
  Table,
  FinancialArchive,
} from './types.js';

export type MutationInput = {
  path: string;
  body?: unknown;
  method?: string;
  mergeIntegration?: boolean;
};
export type Query<T> = ReturnType<typeof useQuery<T>>;
export interface WorkspaceData {
  propertyId: string;
  outletId: string;
  currentProperty: Property;
  currentOutlet: Outlet | undefined;
  outlets: Query<Outlet[]>;
  menuItems: Query<MenuItem[]>;
  menuCategories: Query<MenuCategory[]>;
  outletMenu: Query<OutletMenuItem[]>;
  rooms: Query<Room[]>;
  tables: Query<Table[]>;
  financialArchives: Query<FinancialArchive[]>;
  integrationConfig: Query<PropertyIntegrationConfig>;
  firsConfig: Query<FirsProviderConfigInput>;
  mutate: ReturnType<typeof useMutation<unknown, Error, MutationInput>>;
  savedVersion: number;
  setScopeProtection?: (value: { dirty: boolean; busy: boolean }) => void;
  submit: (handler: (form: FormData) => void) => (event: FormEvent<HTMLFormElement>) => void;
}
export const WorkspaceContext = createContext<WorkspaceData | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('Management workspace is unavailable');
  return value;
}
