"use client";

import { useEffect, useState } from "react";
import { Button } from "../Button";
import { Field } from "../Field";
import { Modal } from "../Modal";

type NoteModalProps = {
  open: boolean;
  itemName: string;
  note: string;
  busy: boolean;
  onCancel: () => void;
  onSave: (note: string) => void;
};

export function NoteModal({
  open,
  itemName,
  note,
  busy,
  onCancel,
  onSave,
}: NoteModalProps) {
  const [draft, setDraft] = useState(note);

  useEffect(() => {
    if (open) {
      setDraft(note);
    }
  }, [open, note]);

  return (
    <Modal open={open}>
      <h2 className="mb-3 text-2xl font-semibold text-ink">Notes for {itemName}</h2>
      <Field
        label="Item note"
        value={draft}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button className="flex-1" onClick={() => onSave(draft)} disabled={busy}>
          Save note
        </Button>
      </div>
    </Modal>
  );
}
