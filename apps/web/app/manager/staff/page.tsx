"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createOwnerStaff,
  deactivateOwnerStaff,
  fetchMe,
  fetchOwnerStaff,
  isManagerRole,
  isOwnerRole,
  logout,
  reactivateOwnerStaff,
  resetOwnerStaffPin,
  type OwnerStaffMember,
} from "../../../lib/api";
import { PinDots, PinPad } from "../../../components/PinPad";
import { clearSessionToken, getSessionToken } from "../../../lib/session";
import { handleBootFailure } from "../../../lib/boot";
import { pinInput } from "../../../lib/input";

const ROLES = [
  "owner",
  "manager",
  "cashier",
  "waiter",
  "kitchen",
  "front_desk",
] as const;

type PendingAction =
  | { type: "create" }
  | { type: "pin"; staff: OwnerStaffMember }
  | { type: "deactivate"; staff: OwnerStaffMember }
  | { type: "reactivate"; staff: OwnerStaffMember };

export default function StaffPinsPage() {
  const router = useRouter();
  const [ownerId, setOwnerId] = useState("");
  const [staff, setStaff] = useState<OwnerStaffMember[]>([]);
  const [name, setName] = useState("");
  const [role, setRole] = useState<(typeof ROLES)[number]>("waiter");
  const [newPin, setNewPin] = useState("");
  const [resetPins, setResetPins] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [ownerPin, setOwnerPin] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  async function loadStaff(): Promise<void> {
    const result = await fetchOwnerStaff();
    setStaff(result.staff);
  }

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!isOwnerRole(me.user.role)) {
          router.replace(isManagerRole(me.user.role) ? "/manager/menu" : "/menu");
          return;
        }
        setOwnerId(me.user.id);
        await loadStaff();
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
      }
    }

    void boot();
  }, [router]);

  function startAction(action: PendingAction): void {
    setError("");
    setOwnerPin("");
    setPending(action);
  }

  async function confirmAction(): Promise<void> {
    if (!pending || !ownerId) {
      return;
    }
    const approval = { approverUserId: ownerId, managerPin: ownerPin };
    try {
      if (pending.type === "create") {
        await createOwnerStaff({
          name,
          role,
          pin: newPin,
          ...approval,
        });
        setName("");
        setRole("waiter");
        setNewPin("");
      } else if (pending.type === "pin") {
        await resetOwnerStaffPin(pending.staff.id, {
          pin: resetPins[pending.staff.id] ?? "",
          ...approval,
        });
        setResetPins((current) => ({ ...current, [pending.staff.id]: "" }));
        if (pending.staff.id === ownerId) {
          clearSessionToken();
          router.replace("/");
          return;
        }
      } else if (pending.type === "deactivate") {
        await deactivateOwnerStaff(pending.staff.id, approval);
      } else {
        await reactivateOwnerStaff(pending.staff.id, approval);
      }
      setPending(null);
      setOwnerPin("");
      await loadStaff();
      setError("");
    } catch (actionError) {
      setOwnerPin("");
      setError(
        actionError instanceof Error ? actionError.message : "Action failed",
      );
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await logout();
    } catch {
      // Local logout still proceeds if the server session is already gone.
    }
    clearSessionToken();
    router.replace("/");
  }

  if (!ready) {
    return (
      <main className="min-h-screen bg-canvas p-6">
        <p className="text-lg">Loading…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-canvas p-6">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold">Staff and PINs</h1>
        <div className="flex gap-3">
          <button
            type="button"
            className="min-h-14 rounded-lg bg-white px-6 text-lg shadow"
            onClick={() => router.push("/manager/menu")}
          >
            Back
          </button>
          <button
            type="button"
            className="min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
            onClick={() => {
              void handleLogout();
            }}
          >
            Logout
          </button>
        </div>
      </div>

      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}

      <section className="mb-8 rounded-lg bg-white p-4 shadow">
        <h2 className="mb-4 text-2xl font-semibold">Add staff</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <select
            className="min-h-14 rounded-lg border px-4 text-lg"
            value={role}
            onChange={(event) =>
              setRole(event.target.value as (typeof ROLES)[number])
            }
          >
            {ROLES.map((staffRole) => (
              <option key={staffRole} value={staffRole}>
                {staffRole}
              </option>
            ))}
          </select>
          <input
            className="min-h-14 rounded-lg border px-4 text-lg"
            placeholder="PIN"
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={newPin}
            onChange={(event) => setNewPin(pinInput(event.target.value))}
          />
        </div>
        <button
          type="button"
          className="mt-4 min-h-14 rounded-lg bg-accent px-6 text-lg text-on-accent"
          onClick={() => startAction({ type: "create" })}
        >
          Add staff
        </button>
      </section>

      <div className="space-y-3">
        {staff.map((member) => (
          <section key={member.id} className="rounded-lg bg-white p-4 shadow">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xl font-medium">{member.name}</p>
                <p className="text-lg">
                  {member.role} · {member.isActive ? "Active" : "Inactive"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className="min-h-14 w-36 rounded-lg border px-4 text-lg"
                  placeholder="New PIN"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={resetPins[member.id] ?? ""}
                  onChange={(event) =>
                    setResetPins((current) => ({
                      ...current,
                      [member.id]: pinInput(event.target.value),
                    }))
                  }
                />
                <button
                  type="button"
                  className="min-h-14 rounded-lg bg-stone-900 px-5 text-lg text-white"
                  onClick={() => startAction({ type: "pin", staff: member })}
                >
                  Set PIN
                </button>
                {member.isActive ? (
                  <button
                    type="button"
                    className="min-h-14 rounded-lg bg-stone-200 px-5 text-lg"
                    onClick={() =>
                      startAction({ type: "deactivate", staff: member })
                    }
                  >
                    Deactivate
                  </button>
                ) : (
                  <button
                    type="button"
                    className="min-h-14 rounded-lg bg-emerald-700 px-5 text-lg text-white"
                    onClick={() =>
                      startAction({ type: "reactivate", staff: member })
                    }
                  >
                    Reactivate
                  </button>
                )}
              </div>
            </div>
          </section>
        ))}
      </div>

      {pending ? (
        <div className="fixed inset-0 z-20 flex items-end justify-center overflow-y-auto bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-md rounded-lg bg-white p-5 shadow">
            <h2 className="mb-4 text-2xl font-semibold">Confirm with your PIN</h2>
            <p className="mb-2 text-lg">Owner PIN</p>
            <PinDots value={ownerPin} />
            <div className="mb-4 flex justify-center">
              <PinPad value={ownerPin} onChange={setOwnerPin} />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                className="min-h-12 flex-1 rounded-lg bg-stone-200 text-lg"
                onClick={() => {
                  setPending(null);
                  setOwnerPin("");
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="min-h-12 flex-1 rounded-lg bg-accent text-lg text-on-accent"
                onClick={() => {
                  void confirmAction();
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
