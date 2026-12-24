import { redirect } from "next/navigation";

import { FinancePageContent } from "@/components/finance/FinancePageContent";
import { getCurrentUser } from "@/lib/auth";

export default async function AccountPage({ params }: { params: Promise<{ accountId: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/logout");
  const { accountId } = await params;
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
      <FinancePageContent userId={user.uid} accountId={accountId} />
    </main>
  );
}
