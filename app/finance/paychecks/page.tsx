import { redirect } from "next/navigation";

import { PaycheckPlannerContent } from "@/components/finance/PaycheckPlannerContent";
import { getCurrentUser } from "@/lib/auth";

export default async function PaychecksPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/logout");
  return <main className="mx-auto w-full max-w-6xl p-4 sm:p-6"><PaycheckPlannerContent /></main>;
}
