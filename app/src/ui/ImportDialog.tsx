import { useEffect, useRef, useState } from "preact/hooks";
import { session } from "../engine/app-session";

export function ImportDialog() {
  const open = session.importOpen.value;
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setError("");
      el.showModal();
      field.current?.focus();
    } else if (!open && el.open) el.close();
  }, [open]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await session.importCode(field.current?.value ?? "");
      if (result.error) setError(result.error);
      else if (field.current) field.current.value = "";
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      class="import-dialog"
      data-testid="import-dialog"
      aria-labelledby="import-title"
      onClose={() => {
        session.importOpen.value = false;
      }}
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h2 id="import-title">Import a build</h2>
        <label class="field">
          <span>Paste a Path of Building 2 code</span>
          <textarea
            ref={field}
            data-testid="import-code"
            rows={6}
            spellcheck={false}
            autocomplete="off"
            aria-invalid={error !== ""}
            aria-describedby="import-error"
            onInput={() => setError("")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void submit();
              }
            }}
          />
        </label>
        <p id="import-error" class="import-error" data-testid="import-error" role="alert">
          {error}
        </p>
        <div class="dialog-buttons">
          <button type="submit" data-testid="import-submit" disabled={busy}>
            Import
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="import-cancel"
            onClick={() => {
              session.importOpen.value = false;
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
