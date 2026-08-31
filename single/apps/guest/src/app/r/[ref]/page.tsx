import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

interface MenuPageProps {
  params: { ref: string };
  searchParams: { lang?: string };
}

export default function MenuPage({ params, searchParams }: MenuPageProps) {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-gray-500">Loading menu…</p>}>
      <div className="min-h-screen bg-gray-50">
        <div className="mx-auto max-w-2xl p-4">
          <h1 className="text-xl font-bold text-gray-900">Menu</h1>
          <p className="mt-1 text-xs text-gray-500">
            ref: {params.ref.slice(0, 8)}… · lang: {searchParams.lang ?? 'auto'}
          </p>
          <div className="mt-6 space-y-3">
            <p className="text-sm text-gray-400">
              (Phase 1 Sprint M-1 renders the menu from <code>/api/v1/menu</code>)
            </p>
          </div>
        </div>
      </div>
    </Suspense>
  );
}
