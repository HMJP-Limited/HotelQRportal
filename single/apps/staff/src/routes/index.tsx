import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { currentUser, isAuthenticated } from '../lib/auth.js';

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    if (!isAuthenticated()) throw redirect({ to: '/login' });
  },
  component: DashboardPage,
});

interface Property {
  id: string;
  name: string;
  outlets: unknown[];
  _count: { rooms: number; menuItems: number };
}

function DashboardPage() {
  const user = currentUser();
  const properties = useQuery({
    queryKey: ['properties'],
    queryFn: () => api<Property[]>('/api/v1/admin/properties'),
  });
  const counts = (properties.data ?? []).reduce(
    (total, property) => ({
      outlets: total.outlets + property.outlets.length,
      rooms: total.rooms + property._count.rooms,
      dishes: total.dishes + property._count.menuItems,
    }),
    { outlets: 0, rooms: 0, dishes: 0 },
  );

  return (
    <main className="staff-page">
      <header className="staff-page__header">
        <div>
          <span className="staff-eyebrow">Operations</span>
          <h1>Welcome, {user?.name?.split(' ')[0]}</h1>
          <p>Your hotel catalog at a glance.</p>
        </div>
        <Link className="staff-primary" to="/catalog">
          Manage catalog
        </Link>
      </header>
      {properties.isError ? <p className="form-error">Could not load hotel data.</p> : null}
      <div className="metric-grid">
        <Metric title="Properties" value={properties.data?.length ?? 0} />
        <Metric title="Outlets" value={counts.outlets} />
        <Metric title="Rooms" value={counts.rooms} />
        <Metric title="Dishes" value={counts.dishes} />
      </div>
      <section className="staff-panel">
        <div className="panel-heading">
          <div>
            <h2>Getting ready for service</h2>
            <p>Complete the catalog flow in order.</p>
          </div>
        </div>
        <ol className="readiness-list">
          <li>
            <span>1</span>
            <div>
              <strong>Create outlets and destinations</strong>
              <p>Add room-service outlets, rooms, restaurant tables, or standing outlets.</p>
            </div>
          </li>
          <li>
            <span>2</span>
            <div>
              <strong>Build the menu</strong>
              <p>Add reviewed translations, structured allergens, prices, and dayparts.</p>
            </div>
          </li>
          <li>
            <span>3</span>
            <div>
              <strong>Print QR cards</strong>
              <p>Generate stable cards for nightstands, desks, bathrooms, or table tents.</p>
            </div>
          </li>
        </ol>
      </section>
    </main>
  );
}

function Metric({ title, value }: { title: string; value: number }) {
  return (
    <div className="metric-card">
      <span>{title}</span>
      <strong>{value}</strong>
    </div>
  );
}
