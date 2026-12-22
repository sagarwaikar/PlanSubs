export default function RootLoading() {
  return (
    <main className="min-h-screen bg-[#FAFAFC] flex items-center justify-center p-6">
      <div
        role="status"
        aria-label="Loading MemSubs"
        className="w-full max-w-md rounded-2xl border border-[#E6DDF0] bg-white p-7 shadow-[var(--memsubs-shadow-card)] space-y-4"
      >
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#EDE4F8] animate-pulse" />
          <div className="space-y-2 flex-1">
            <div className="h-4 w-36 rounded-md bg-[#F3EFF7] animate-pulse" />
            <div className="h-3 w-48 rounded-md bg-[#F8F5FC] animate-pulse" />
          </div>
        </div>
        <div className="space-y-2.5 pt-2">
          <div className="h-3 w-full rounded-md bg-[#F3EFF7] animate-pulse" />
          <div className="h-3 w-5/6 rounded-md bg-[#F8F5FC] animate-pulse" />
          <div className="h-10 w-full rounded-xl bg-[#F3EFF7] animate-pulse mt-3" />
        </div>
      </div>
    </main>
  );
}
