import { redirect } from "next/navigation";

import { FinancePageContent } from "@/components/finance/FinancePageContent";
import { getCurrentUser } from "@/lib/auth";

export default async function FinancePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/logout");
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <FinancePageContent userId={user.uid} />
    </main>
  );
}
