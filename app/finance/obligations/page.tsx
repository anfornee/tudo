import { redirect } from "next/navigation";

import { ObligationsPageContent } from "@/components/finance/ObligationsPageContent";
import { getCurrentUser } from "@/lib/auth";

export default async function ObligationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/logout");
  return <main className="mx-auto w-full max-w-6xl p-4 sm:p-6"><ObligationsPageContent /></main>;
}
