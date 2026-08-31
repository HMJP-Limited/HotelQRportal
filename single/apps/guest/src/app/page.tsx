export default function Home() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-4">
      <h1 className="text-2xl font-bold text-gray-900">Hotel QR Ordering</h1>
      <p className="mt-2 text-sm text-gray-500">
        Scan a QR code in your room, at the pool, or at a restaurant table to start.
      </p>
      <div className="mt-8 rounded-2xl border border-gray-200 bg-white p-8 text-center">
        <p className="text-sm text-gray-400">No outlet selected</p>
        <p className="mt-1 text-xs text-gray-400">
          The order.&lt;hotelbrand&gt;.com/r/&#123;ref&#125; URL carries your room/table context.
        </p>
      </div>
    </div>
  );
}
