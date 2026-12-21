"use client";

import { useEffect, useState } from "react";
import { fetchStaff, type StaffMember } from "../lib/api";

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

  useEffect(() => {
    if (!open) {
      return;
    }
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
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-lg bg-white p-5 shadow">
        <h2 className="mb-4 text-2xl font-semibold">{title}</h2>
        <label className="mb-2 block text-lg">Approver</label>
        <select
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
        <input
          className="mb-4 min-h-12 w-full rounded-lg border px-3 text-lg"
          placeholder="Manager PIN"
          type="password"
          value={managerPin}
          onChange={(event) => setManagerPin(event.target.value)}
        />
        <div className="flex gap-2">
          <button
            type="button"
            className="min-h-12 flex-1 rounded-lg bg-stone-200 text-lg"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="min-h-12 flex-1 rounded-lg bg-stone-900 text-lg text-white"
            onClick={() => onApprove({ approverUserId, managerPin })}
          >
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}
