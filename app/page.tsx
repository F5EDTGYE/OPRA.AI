import Link from "next/link";
export default function Home() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <svg width="56" height="56" viewBox="0 0 56 56" fill="none" role="img" aria-label="OPRA">
        <path d="M28 3 50 16v24L28 53 6 40V16Z" stroke="#c9ccd6" strokeWidth="3" />
        <path d="M28 17 38 28 28 39 18 28Z" fill="#7c5cff" />
      </svg>
      <h1 className="mt-10 text-4xl font-light leading-tight text-white">The intelligence behind business.</h1>
      <p className="mt-5 text-lg">Keep your customers, products, stock and orders in one secure workspace.</p>
      <Link href="/app" className="btn mt-8">Open OPRA AI</Link>
    </main>
  );
}
