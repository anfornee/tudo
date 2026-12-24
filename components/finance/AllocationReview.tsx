import { useState } from "react";
import { Button } from "@/components/ui/button";
import { allocationBrief, reviewLines, reviewPrompt } from "@/lib/finance/allocation-review";
import { formatMinorCurrency } from "@/lib/finance/money";
import type { PaycheckPlanningContext } from "@/lib/finance/types";
import type { PaycheckPlanLineDraft } from "@/lib/finance/client";

export function AllocationReview({ context, occurrenceId, replace }: {
  context: PaycheckPlanningContext;
  occurrenceId: string;
  replace: (lines: PaycheckPlanLineDraft[]) => void;
}) {
  const [priorities, setPriorities] = useState("");
  const [response, setResponse] = useState("");
  const [message, setMessage] = useState("");
  const [proposal, setProposal] = useState<ReturnType<typeof reviewLines>>();
  const brief = allocationBrief(context, occurrenceId, priorities);

  async function copy() {
    try {
      await navigator.clipboard.writeText(reviewPrompt(brief));
      setMessage("Copied. Paste into ChatGPT, then bring the JSON back here.");
    } catch {
      setMessage("Select the brief below and copy it manually.");
    }
  }

  function preview() {
    try {
      setProposal(reviewLines(brief, response));
      setMessage("");
    } catch (error) {
      setMessage(error instanceof SyntaxError ? "Paste only the JSON object." : String(error));
    }
  }

  return <details className="rounded-2xl border p-4">
    <summary className="cursor-pointer font-medium">Plan ahead with ChatGPT</summary>
    <div className="mt-3 space-y-3 text-sm">
      <p>Start with an empty draft. The brief includes balances, bills, future paydays and up to four confirmed plans. Only you choose where to share it.</p>
      <textarea className="w-full rounded-lg border p-2 text-base" aria-label="Planning priorities"
        placeholder="Christmas goal, amount already saved, shopping deadline, weekly spending, checking cushion…"
        value={priorities} onChange={event => setPriorities(event.target.value)} />
      <details><summary>Review what you’ll share</summary>
        <textarea readOnly aria-label="Planning brief" className="h-40 w-full" value={reviewPrompt(brief)} />
      </details>
      <Button variant="outline" onClick={() => void copy()}>Copy planning brief</Button>
      <textarea className="w-full rounded-lg border p-2 text-base" aria-label="ChatGPT proposal JSON"
        placeholder="Paste proposal JSON" value={response}
        onChange={event => { setProposal(undefined); setResponse(event.target.value); }} />
      <Button variant="outline" onClick={preview}>Preview proposal</Button>
      <p role="status">{message}</p>
      {proposal && <>
        <ul className="divide-y">{proposal.lines.map((line,index) => <li key={index} className="py-2">
          <strong>{line.destination} · ${line.amount}</strong> {line.type === "account_transfer" && "(manual transfer)"}
          <p>{line.label}</p>
        </li>)}</ul>
        <p>Remaining {formatMinorCurrency(proposal.remaining)}</p>
        <Button onClick={() => replace(proposal.lines.map(({ type, label, amount, bucketId, destinationAccountId }) => ({
          id: crypto.randomUUID(), type, label, amount, bucketId, destinationAccountId, obligationOccurrenceId: null,
        })))}>Use in editor</Button>
      </>}
    </div>
  </details>;
}
