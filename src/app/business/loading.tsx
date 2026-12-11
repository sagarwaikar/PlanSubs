export default function BusinessLoading() {
  return (
    <div className="space-y-5 animate-pulse" aria-label="Loading workspace">
      <div className="h-8 w-56 rounded-lg bg-[#EFE8F6]" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 rounded-2xl border border-[#EAE5EF] bg-white" />
        ))}
      </div>
      <div className="h-72 rounded-2xl border border-[#EAE5EF] bg-white" />
    </div>
  );
}
