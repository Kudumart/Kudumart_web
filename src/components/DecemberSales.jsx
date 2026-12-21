import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Gift } from 'lucide-react';
import { Link } from 'react-router-dom';
import ProductCard from './ProductCard';
import { biggestSaving, decemberDeals, isDecemberSale, timeLeft } from '../utils/decemberSale';
import '../styles/december.css';

// Fixed "random" snowflakes so the layout doesn't change between renders.
const FLAKES = Array.from({ length: 42 }, (_, i) => {
  const r = (n) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return { x: r(1) * 100, size: 2 + r(2) * 5, duration: 7 + r(3) * 9, delay: -r(4) * 16, drift: (r(5) - 0.5) * 60, opacity: 0.35 + r(6) * 0.6 };
});

export function Snowfall() {
  return (
    <div className="dsale-snow" aria-hidden="true">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          style={{ '--x': `${f.x}%`, '--size': `${f.size}px`, '--dur': `${f.duration}s`, '--delay': `${f.delay}s`, '--drift': `${f.drift}px`, '--op': f.opacity }}
        />
      ))}
    </div>
  );
}

/** A CSS 3D gift box that floats and slowly turns. */
export function Gift3D({ size = 128 }) {
  return (
    <div className="gift3d" style={{ '--g': `${size}px` }} aria-hidden="true">
      <div className="gift3d__float">
        <div className="gift3d__box">
          <span className="gift3d__face gift3d__face--front" />
          <span className="gift3d__face gift3d__face--back" />
          <span className="gift3d__face gift3d__face--left" />
          <span className="gift3d__face gift3d__face--right" />
          <span className="gift3d__face gift3d__face--top" />
          <span className="gift3d__face gift3d__face--bottom" />
          <span className="gift3d__bow gift3d__bow--l" />
          <span className="gift3d__bow gift3d__bow--r" />
        </div>
      </div>
      <div className="gift3d__shadow" />
    </div>
  );
}

const pad = (n) => String(n).padStart(2, '0');

export function Countdown() {
  const [left, setLeft] = useState(() => timeLeft());
  useEffect(() => {
    const id = setInterval(() => setLeft(timeLeft()), 1000);
    return () => clearInterval(id);
  }, []);
  const units = [['days', 'Days'], ['hours', 'Hrs'], ['minutes', 'Min'], ['seconds', 'Sec']];
  return (
    <div className="dsale-countdown" role="timer" aria-label={`Sale ends in ${left.days} days, ${left.hours} hours and ${left.minutes} minutes`}>
      {units.map(([key, label]) => (
        <div className="dsale-countdown__unit" key={key}>
          <span className="dsale-countdown__num" key={left[key]}>{pad(left[key])}</span>
          <small>{label}</small>
        </div>
      ))}
    </div>
  );
}

/** Wraps a card so it tilts in 3D toward the pointer. */
function TiltCard({ children, index }) {
  const ref = useRef(null);
  const move = (event) => {
    const el = ref.current;
    if (!el || event.pointerType === 'touch') return;
    const box = el.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    el.style.setProperty('--ry', `${x * 12}deg`);
    el.style.setProperty('--rx', `${-y * 10}deg`);
    el.style.setProperty('--gx', `${(x + 0.5) * 100}%`);
    el.style.setProperty('--gy', `${(y + 0.5) * 100}%`);
  };
  const leave = () => {
    ref.current?.style.setProperty('--ry', '0deg');
    ref.current?.style.setProperty('--rx', '0deg');
  };
  return (
    <div className="dsale-card" ref={ref} onPointerMove={move} onPointerLeave={leave} style={{ '--i': index }}>
      <div className="dsale-card__inner">
        {children}
        <span className="dsale-card__glare" aria-hidden="true" />
      </div>
    </div>
  );
}

/** The festive banner: snow, 3D gift, headline, countdown. */
export function DecemberBanner({ saving, count, compact = false, children }) {
  return (
    <div className={`dsale-banner ${compact ? 'dsale-banner--compact' : ''}`}>
      <Snowfall />
      <div className="dsale-banner__glow" aria-hidden="true" />
      <div className="dsale-banner__copy">
        <div className="dsale-eyebrow">KUDUMART DECEMBER SALES</div>
        <h2 className="dsale-title" id={compact ? undefined : 'dsale-heading'}>
          December <span>Sales</span>
        </h2>
        <p className="dsale-sub">
          {saving > 0 ? <>Up to <strong>{saving}% off</strong> trending picks</> : 'Big price drops on trending picks'}
          {count > 0 && <> · {count} deals</>}. Ends 31 December.
        </p>
        <Countdown />
        {children}
      </div>
      <div className="dsale-banner__art">
        <div className="dsale-tag3d" aria-hidden="true">
          <span className="dsale-tag3d__front">{saving > 0 ? `-${saving}%` : 'SALE'}</span>
          <span className="dsale-tag3d__back">SALE</span>
        </div>
        <Gift3D size={compact ? 104 : 132} />
      </div>
    </div>
  );
}

export default function DecemberSalesSection({ products }) {
  const track = useRef(null);
  const sectionRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const deals = useMemo(() => decemberDeals(products?.data), [products?.data]);
  const saving = biggestSaving(deals);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return undefined; }
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setVisible(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [deals.length]);

  if (!isDecemberSale() || (!products?.loading && deals.length === 0)) return null;

  const scroll = (direction) =>
    track.current?.scrollBy({ left: direction * Math.max(track.current.clientWidth * 0.8, 260), behavior: 'smooth' });

  return (
    <section ref={sectionRef} className={`section container dsale ${visible ? 'is-visible' : ''}`} aria-labelledby="dsale-heading">
      <DecemberBanner saving={saving} count={deals.length}>
        <div className="dsale-actions">
          <Link to="/december-sales" className="dsale-cta">
            <Gift size={17} /> Shop all December deals <ArrowRight size={16} />
          </Link>
          <div className="dsale-arrows">
            <button type="button" onClick={() => scroll(-1)} aria-label="Scroll December deals left"><ArrowLeft size={17} /></button>
            <button type="button" onClick={() => scroll(1)} aria-label="Scroll December deals right"><ArrowRight size={17} /></button>
          </div>
        </div>
      </DecemberBanner>
      <div className="dsale-rail" ref={track}>
        {products?.loading && deals.length === 0
          ? Array.from({ length: 5 }, (_, i) => <div key={i} className="dsale-card dsale-card--skeleton" />)
          : deals.slice(0, 16).map((product, i) => (
            <TiltCard key={product.id} index={i}>
              <ProductCard product={product} />
            </TiltCard>
          ))}
      </div>
    </section>
  );
}
