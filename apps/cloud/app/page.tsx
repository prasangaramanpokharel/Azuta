import { env } from "cloudflare:workers";
import { WebIntelStudio } from "../components/WebIntelStudio";
import { listRecentJobs } from "../lib/storage";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const runtimeEnv = env as unknown as { DB?: D1Database };
  let initialJobs: Awaited<ReturnType<typeof listRecentJobs>> = [];
  try {
    initialJobs = await listRecentJobs(runtimeEnv.DB, 12);
  } catch {
    initialJobs = [];
  }

  return (
    <main className="min-h-screen text-slate-100">
      <WebIntelStudio initialJobs={initialJobs} />
    </main>
  );
}
