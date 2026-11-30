import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="zv-section zv-wrap zv-notfound" aria-labelledby="zv-404-title">
      <h1 id="zv-404-title" className="zv-h2">
        This ring is not in the shop
      </h1>
      <p>It may have sold out or moved. Every ring we have is in the shop.</p>
      <Link className="zv-btn zv-btn-gold" href="/shop">
        Shop all rings
      </Link>
    </section>
  );
}
