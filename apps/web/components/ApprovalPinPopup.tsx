"use client";

import { useEffect, useState } from "react";
import { fetchStaff, type StaffMember } from "../lib/api";
import { PinDots, PinPad } from "./PinPad";

type ApprovalPinPopupProps = {
  open: boolean;
  title: string;
  onCancel: () => void;
  onApprove: (approval: { approverUserId: string; managerPin: string }) => void;
};

export function ApprovalPinPopup({
  open,
  title,
  onCancel,
  onApprove,
}: ApprovalPinPopupProps) {
  const [approvers, setApprovers] = useState<StaffMember[]>([]);
  const [approverUserId, setApproverUserId] = useState("");
  const [managerPin, setManagerPin] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setBusy(false);
    void fetchStaff().then((result) => {
      const managers = result.staff.filter(
        (member) => member.role === "owner" || member.role === "manager",
      );
      setApprovers(managers);
      setApproverUserId(managers[0]?.id ?? "");
      setManagerPin("");
    });
  }, [open]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center no-print">
      <div className="my-4 w-full max-w-md rounded-card bg-surface p-5 shadow-card">
        <h2 className="mb-4 text-2xl font-semibold">{title}</h2>
        <label className="mb-2 block text-lg" htmlFor="approver">
          Approver
        </label>
        <select
          id="approver"
          className="mb-3 min-h-12 w-full rounded-lg border px-3 text-lg"
          value={approverUserId}
          onChange={(event) => setApproverUserId(event.target.value)}
        >
          {approvers.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name} · {member.role}
            </option>
          ))}
        </select>
        <p className="mb-2 text-lg">Manager PIN</p>
        <PinDots value={managerPin} />
        <div className="flex justify-center">
          <PinPad value={managerPin} onChange={setManagerPin} />
        </div>
        <div className="mt-4 flex gap-3">
          <button
            type="button"
            className="min-h-12 flex-1 rounded-card bg-surface-2 text-lg"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="min-h-12 flex-1 rounded-card bg-accent text-lg text-on-accent disabled:opacity-50"
            disabled={busy || managerPin.length < 4}
            onClick={() => {
              setBusy(true);
              onApprove({ approverUserId, managerPin });
            }}
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
