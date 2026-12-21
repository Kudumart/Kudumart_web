import { useMemo, useState } from 'react';
import { Gift, ShoppingBag } from 'lucide-react';
import { Link } from 'react-router-dom';
import ProductCard from '../components/ProductCard';
import SEO from '../components/SEO';
import { DecemberBanner } from '../components/DecemberSales';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { useApp } from '../contexts/AppContext';
import { catalogApi } from '../api/catalog';
import { useResource } from '../hooks/useResource';
import { biggestSaving, decemberDeals, isDecemberSale } from '../utils/decemberSale';
import { priceFor } from '../utils/format';
import '../styles/december.css';

const SORTS = [
  ['saving', 'Biggest saving'],
  ['low', 'Lowest price'],
  ['high', 'Highest price'],
];

export default function DecemberSales() {
  const { country } = useApp();
  const [sort, setSort] = useState('saving');
  const popular = useResource(
    signal => catalogApi.products({ country: country.name, popular: true, limit: 100, signal }),
    [country.name],
  );
  const deals = useMemo(() => decemberDeals(popular.data), [popular.data]);
  const sorted = useMemo(() => {
    if (sort === 'saving') return deals;
    const list = [...deals];
    return list.sort((a, b) => (sort === 'low' ? 1 : -1) * (priceFor(a).current - priceFor(b).current));
  }, [deals, sort]);

  const seo = (
    <SEO
      title="December Sales — KuduMart"
      description="KuduMart December Sales: big price drops on trending products from verified sellers. Ends 31 December."
      url="https://kudumart.com/december-sales"
    />
  );

  if (!isDecemberSale()) {
    return (
      <div className="container dsale-page">
        {seo}
        <div className="dsale-ended">
          <EmptyState
            icon={Gift}
            title="December Sales have ended"
            description="Thanks for shopping with us. There are still great finds across the marketplace."
            action={<Link to="/catalog"><Button icon={ShoppingBag}>Explore the marketplace</Button></Link>}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="container dsale-page dsale is-visible">
      {seo}
      <DecemberBanner saving={biggestSaving(deals)} count={deals.length} compact />
      <div className="dsale-page__bar">
        <div>
          <h3>All December deals</h3>
          <p>{popular.loading ? 'Finding the best prices…' : `${deals.length} trending products with slashed prices`}</p>
        </div>
        <div className="dsale-sort" role="group" aria-label="Sort December deals">
          {SORTS.map(([key, label]) => (
            <button key={key} type="button" className={sort === key ? 'active' : ''} onClick={() => setSort(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {popular.loading ? (
        <Skeleton className="product-skeleton" label="Loading December deals" />
      ) : sorted.length === 0 ? (
        <EmptyState icon={Gift} title="No deals right now" description="Check back soon, sellers are adding December prices." />
      ) : (
        <div className="dsale-grid">
          {sorted.map(product => (
            <div className="dsale-card" key={product.id}>
              <div className="dsale-card__inner">
                <ProductCard product={product} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
