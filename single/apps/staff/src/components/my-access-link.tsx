import { Link } from '@tanstack/react-router';
import { BadgeCheck } from 'lucide-react';

export function MyAccessLink() {
  return (
    <Link
      to="/my-access"
      className="staff-shell-icon my-access-link"
      title="My access"
      aria-label="My access"
      activeProps={{ 'aria-current': 'page' }}
    >
      <BadgeCheck size={20} aria-hidden />
    </Link>
  );
}
