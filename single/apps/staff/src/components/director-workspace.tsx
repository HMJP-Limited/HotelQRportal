import {Coffee,UsersRound} from 'lucide-react';
import { useTargetCount } from '../lib/use-target-count.js';
import { Target as TargetIcon } from 'lucide-react';
import { MyAccessLink } from './my-access-link.js';
import type { ReactNode } from 'react';
import { Link, useRouterState } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChartColumnBig, ChartNoAxesCombined, FileText, LockKeyhole, LogOut, Receipt, ShieldCheck, ChartPie } from 'lucide-react';
import { HotelLogo } from '@hotelqr/auth-ui/brand';
import { SessionClock } from '@hotelqr/auth-ui/session-clock';
import { accessToken, clearSession, type StaffIdentity } from '../lib/auth.js';
import { api } from '../lib/api.js';
import { DisplayMode } from '../desktop/display-mode.js';
import './director-workspace.css';

const pages = [
  { to: '/god-view', label: 'God View', icon: ChartNoAxesCombined },
  { to: '/outlet-comparison', label: 'Outlet comparison', icon: ChartColumnBig },
  { to: '/shift-reports', label: 'Shift reports', icon: FileText },
  { to: '/team', label: 'Staff', icon: UsersRound },
  { to: '/transactions', label: 'Transaction Centre', icon: Receipt },
  { to: '/tax-compliance', label: 'Tax & Compliance', icon: FileText },
] as const;

export function DirectorWorkspace({ user, children, onSignOut }: {
  user: StaffIdentity;
  children: ReactNode;
  onSignOut: () => Promise<void>;
}) {
  const location = useRouterState({ select: (s) => s.location });
  const requested = new URLSearchParams(location.searchStr).get('propertyId');
  const assignments = user.roles.filter((r) => r.role === 'director');
  const propertyId = assignments.find((r) => r.propertyId === requested)?.propertyId ?? assignments[0]!.propertyId;
  const varianceCount=useTargetCount(propertyId,user.id,true);
  const directory = useQuery({
    queryKey: ['director-properties', user.id, assignments[0]!.propertyId],
    queryFn: () => api<{ id: string; name: string }[]>('/api/v1/staff/oversight/' + assignments[0]!.propertyId + '/directory'),
    retry: false,
    gcTime: 0,
  });
  const property = directory.data?.find((p) => p.id === propertyId);
  const full = assignments.some((r) => r.propertyId === propertyId && !r.outletId);
  return (
    <div className="director-workspace">
      <SessionClock request={api} token={accessToken} clear={clearSession} />
      <header>
        <div className="director-brand">
          <HotelLogo hotelName={property?.name} surface="dark" />
          <div className="director-heading">
            <strong>{property?.name ?? 'Director reports'}</strong>
            <span>{user.isTestAccount && 'LIVE TEST · '}{user.name} · {full ? 'Entire property' : 'Assigned outlets'}</span>
          </div>
        </div>
        <span className="director-status"><LockKeyhole size={14} /> Director · Oversight</span>
        <DisplayMode />
        <MyAccessLink />
        <Link to="/security" aria-label="Account security"><ShieldCheck size={18} /><span>Account security</span></Link>
        <button onClick={() => void onSignOut()}><LogOut size={17} />Sign out</button>
      </header>
      <nav aria-label="Director reports">
        {full&&<><Link to="/breakfast" search={{propertyId}} aria-current={location.pathname==='/breakfast'?'page':undefined}><Coffee size={18}/>Breakfast register</Link><Link to="/breakfast-receipts" search={{propertyId}} aria-current={location.pathname==='/breakfast-receipts'?'page':undefined}><Receipt size={18}/>Breakfast receipts</Link></>}
        {pages.map(({to,label,icon: Icon}) =>
          <Link key={to} to={to} search={{propertyId}} aria-current={location.pathname === to ? 'page' : undefined}>
            <Icon size={18} />{label}
          </Link>
        )}
        <Link to="/performance-targets" search={{propertyId}} aria-current={location.pathname === "/performance-targets" ? "page" : undefined}><TargetIcon size={18}/>Targets{varianceCount>0 && " ("+varianceCount+")"}</Link>
        <Link to="/executive-analytics" search={{propertyId}} aria-current={location.pathname === "/executive-analytics" ? "page" : undefined}><ChartPie size={18}/>Executive analytics</Link>
        {(directory.data?.length ?? 0) > 1 && <div className="director-properties">
          {directory.data?.map((p) => <Link key={p.id} to="/god-view" search={{propertyId:p.id}}
            aria-current={p.id === propertyId ? 'true' : undefined}>{p.name}</Link>)}
        </div>}
      </nav>
      <div className="director-content">{children}</div>
    </div>
  );
}
