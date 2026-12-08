import { useEffect, useRef, useState } from "preact/hooks";
import { session } from "../engine/app-session";
import type { LibraryEntry } from "../library/library";
import {
  buildRows,
  buildsOpen,
  closeBuilds,
  copyBuild,
  deleteBuild,
  openBuild,
  openEntry,
  otherVersionBuilds,
  otherVersions,
  renameBuild,
  restoreBeforeAssistant,
  undoDelete,
} from "./builds";
import { otherVersionText } from "./old-builds-view";
import { chooseVersion, graph } from "./state";

/** "Class / Ascendancy · Level n · Skill", without what is empty. */
function summary(entry: LibraryEntry): string {
  const g = graph.value;
  const ascendancy = g?.ascendancies.find((a) => a.id === entry.ascendancy)?.name ?? entry.ascendancy;
  const who = [entry.className, ascendancy].filter((p) => p !== "").join(" / ");
  return [who, entry.level > 0 ? `Level ${entry.level}` : "", entry.skillName ?? ""]
    .filter((p) => p !== "")
    .join(" · ");
}

function Row(props: { entry: LibraryEntry; open: boolean }) {
  const { entry } = props;
  const [renaming, setRenaming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) {
      field.current?.focus();
      field.current?.select();
    }
  }, [renaming]);

  if (entry.deleted) {
    return (
      <li class="build-row deleted" data-testid="build-row-deleted" data-id={entry.id}>
        <span class="build-deleted-text">Deleted: {entry.name}</span>
        <button
          type="button"
          class="secondary build-undo"
          data-testid="build-undo"
          onClick={() => void undoDelete(entry.id)}
        >
          Undo
        </button>
      </li>
    );
  }

  const save = async () => {
    const value = field.current?.value ?? "";
    if (value.trim() === "" || value.trim().length > 60) return;
    if (await renameBuild(entry.id, value)) setRenaming(false);
  };

  if (renaming) {
    return (
      <li class="build-row renaming" data-testid="build-row" data-id={entry.id}>
        <input
          ref={field}
          class="build-name-field"
          data-testid="build-name-field"
          type="text"
          maxLength={60}
          value={entry.name}
          aria-label="Name of the build"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              // only the field closes, not the dialog
              e.preventDefault();
              e.stopPropagation();
              setRenaming(false);
            }
          }}
        />
        <div class="build-actions">
          <button type="button" data-testid="build-rename-save" onClick={() => void save()}>
            Save
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="build-rename-cancel"
            onClick={() => setRenaming(false)}
          >
            Cancel
          </button>
        </div>
      </li>
    );
  }

  const changedByAssistant = entry.assistant !== undefined && (entry.revs ?? []).includes(entry.assistant);
  return (
    <li
      class={props.open ? "build-row open" : "build-row"}
      data-testid="build-row"
      data-id={entry.id}
      data-open={props.open}
    >
      <button
        type="button"
        class="build-main"
        data-testid="build-select"
        aria-current={props.open ? "true" : undefined}
        onClick={() => {
          closeBuilds();
          void openBuild(entry.id);
        }}
      >
        <span class="build-title">
          <span class="build-name" data-testid="build-name">
            {entry.name}
          </span>
          {props.open && (
            <span class="build-badge" data-testid="build-open-mark">
              Open
            </span>
          )}
        </span>
        <span class="build-meta" data-testid="build-meta">
          {summary(entry)}
        </span>
        {changedByAssistant && (
          <span class="build-assistant" data-testid="build-assistant-mark">
            {entry.assistantWhy === "tree" ? "Changed to fit this tree" : "Changed by the assistant"}
          </span>
        )}
      </button>
      <div class="build-actions">
        <button type="button" class="secondary" data-testid="build-rename" onClick={() => setRenaming(true)}>
          Rename
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="build-copy"
          onClick={() => void copyBuild(entry.id)}
        >
          Copy
        </button>
        {changedByAssistant && (
          <button
            type="button"
            class="secondary build-restore"
            data-testid="build-restore"
            onClick={() => {
              closeBuilds();
              void restoreBeforeAssistant(entry.id);
            }}
          >
            Restore the version before
          </button>
        )}
        {!props.open && (
          <button
            type="button"
            class="secondary"
            data-testid="build-delete"
            onClick={() => void deleteBuild(entry.id)}
          >
            Delete
          </button>
        )}
      </div>
      {props.open && (
        <p class="build-open-note newbuild-hint" data-testid="build-open-note">
          To delete this build, open another one first.
        </p>
      )}
    </li>
  );
}

export function BuildsDialog() {
  const open = buildsOpen.value;
  const rows = buildRows.value;
  const others = otherVersionBuilds.value;
  const versions = otherVersions.value;
  const openId = openEntry.value?.id;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      class="import-dialog builds-dialog"
      data-testid="builds-dialog"
      aria-labelledby="builds-title"
      onClose={closeBuilds}
    >
      <h2 id="builds-title">Builds</h2>
      <ul class="build-list" data-testid="build-list">
        {rows.map((entry) => (
          <Row key={entry.id} entry={entry} open={entry.id === openId} />
        ))}
      </ul>
      {others > 0 && (
        <div class="builds-other" data-testid="builds-other">
          {versions.length === 0 ? (
            <p class="builds-other-plain">
              {others === 1 ? "1 build for another game version" : `${others} builds for other game versions`}
            </p>
          ) : (
            versions.map((v) => (
              <p key={v.version} class="builds-other-version">
                <span>{otherVersionText(v)}</span>
                <button
                  type="button"
                  class="secondary"
                  data-testid="builds-other-open"
                  data-version={v.version}
                  onClick={() => {
                    closeBuilds();
                    void chooseVersion(v.version);
                  }}
                >
                  Open {v.version}
                </button>
              </p>
            ))
          )}
        </div>
      )}
      <div class="dialog-buttons builds-buttons">
        <button
          type="button"
          class="secondary"
          data-testid="builds-new"
          onClick={() => {
            closeBuilds();
            session.newBuildOpen.value = true;
          }}
        >
          New build
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="builds-import"
          onClick={() => {
            closeBuilds();
            session.importOpen.value = true;
          }}
        >
          Import
        </button>
        <button type="button" data-testid="builds-close" onClick={closeBuilds}>
          Close
        </button>
      </div>
    </dialog>
  );
}
