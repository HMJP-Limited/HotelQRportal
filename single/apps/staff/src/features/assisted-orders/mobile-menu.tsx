import { useState } from 'react';
import { Check, LayoutGrid, Plus, Search, Utensils } from 'lucide-react';

type Product = {
  id: string;
  name: string;
  imageUrl?: string | null;
  photoFit?: 'contain' | 'cover' | null;
  category?: { id: string; name: string } | null;
};

export function MenuPhoto({ product }: { product: Product }) {
  const [failed, setFailed] = useState('');
  return (
    <span className="mobile-photo">
      {product.imageUrl && failed !== product.imageUrl ? (
        <img
          src={product.imageUrl}
          alt=""
          decoding="async"
          loading="lazy"
          data-fit={product.photoFit}
          onError={() => setFailed(product.imageUrl!)}
        />
      ) : (
        <Utensils aria-hidden size={30} />
      )}
    </span>
  );
}

export function MobileProduct({
  product,
  price,
  count,
  selected,
  open,
}: {
  product: Product;
  price: string;
  count: number;
  selected: boolean;
  open: () => void;
}) {
  return (
    <button
      className="mobile-product"
      type="button"
      aria-pressed={selected}
      aria-haspopup="dialog"
      onClick={open}
    >
      <MenuPhoto product={product} />
      {count > 0 && (
        <span className="mobile-count">
          <Check size={14} aria-hidden />
          {count} in order
        </span>
      )}
      <strong>{product.name}</strong>
      <span className="mobile-price">
        {price}
        <span>
          <Plus size={19} aria-hidden />
        </span>
      </span>
    </button>
  );
}

export function MobileFilters({
  search,
  category,
  products,
  change,
}: {
  search: string;
  category: string;
  products: Product[];
  change: (query: string, categoryId: string) => void;
}) {
  const categories = new Map<string, string>();
  for (const product of products) {
    if (product.category) categories.set(product.category.id, product.category.name);
  }
  return (
    <>
      <label className="mobile-search">
        <Search aria-hidden size={20} />
        <input
          aria-label="Search products"
          type="search"
          placeholder="Search the menu"
          value={search}
          onChange={(e) => change(e.target.value, category)}
        />
      </label>
      {categories.size > 0 && (
        <div className="mobile-categories" role="group" aria-label="Menu categories">
          {[['', 'All items'] as const, ...categories].map(([id, name]) => (
            <button
              type="button"
              key={id}
              aria-pressed={category === id}
              onClick={() => change(search, id)}
            >
              {!id && <LayoutGrid aria-hidden size={15} />} {name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
