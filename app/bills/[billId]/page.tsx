import { redirect } from "next/navigation";

export default async function LegacyBillPage({ params }: { params: Promise<{ billId: string }> }) {
  const { billId } = await params;
  redirect(`/finance/bills/${billId}`);
}
