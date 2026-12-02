import { clearSearch, hitCursor, searchOpen, searchQuery, searchResult, setSearch, stepHit } from "./state";

export const SEARCH_INPUT_ID = "search-input";

/** Moves the keyboard focus to the search field, opening it first on narrow screens. */
export function focusSearch(): void {
  searchOpen.value = true;
  setTimeout(() => {
    const el = document.getElementById(SEARCH_INPUT_ID);
    if (el instanceof HTMLInputElement) {
      el.focus();
      el.select();
    }
  }, 0);
}

/** Text next to the field: how many nodes match, and which one the camera is on. */
export function countText(count: number, cursor: number): string {
  if (count === 0) return "No hits";
  if (cursor >= 0) return `${cursor + 1} / ${count}`;
  return count === 1 ? "1 hit" : `${count} hits`;
}

/** The field with its hit count and the previous, next and clear buttons. */
export function SearchField() {
  const result = searchResult.value;
  const query = searchQuery.value;
  const count = result?.count ?? 0;
  return (
    <div class="search-field">
      <input
        id={SEARCH_INPUT_ID}
        class="search-input"
        data-testid="search-input"
        type="search"
        placeholder="Search nodes"
        aria-label="Search nodes by name or stat"
        autocomplete="off"
        value={query}
        onInput={(e) => setSearch(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            stepHit(e.shiftKey ? -1 : 1);
          } else if (e.key === "Escape") {
            e.preventDefault();
            clearSearch();
            e.currentTarget.blur();
          }
        }}
      />
      <span class="search-count" data-testid="search-count" aria-live="polite">
        {result ? countText(count, hitCursor.value) : ""}
      </span>
      {query !== "" && (
        <>
          <button
            type="button"
            class="secondary"
            data-testid="search-prev"
            aria-label="Previous hit"
            title="Previous hit (Shift+Enter)"
            disabled={count === 0}
            onClick={() => stepHit(-1)}
          >
            <span class="long">Prev</span>
            <span class="short" aria-hidden="true">
              ‹
            </span>
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="search-next"
            aria-label="Next hit"
            title="Next hit (Enter)"
            disabled={count === 0}
            onClick={() => stepHit(1)}
          >
            <span class="long">Next</span>
            <span class="short" aria-hidden="true">
              ›
            </span>
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="search-clear"
            aria-label="Clear search"
            title="Clear (Escape)"
            disabled={query === ""}
            onClick={clearSearch}
          >
            <span class="long">Clear</span>
            <span class="short" aria-hidden="true">
              ✕
            </span>
          </button>
        </>
      )}
    </div>
  );
}

/** Where the player can reach it: in the toolbar of a wide screen. A phone has its own button and row. */
export function Search() {
  return (
    <div class="search">
      <SearchField />
    </div>
  );
}

/** Round button over the tree on a phone: opens and closes the row with the field. */
export function SearchToggle(props: { class?: string }) {
  const open = searchOpen.value || searchQuery.value !== "";
  return (
    <button
      type="button"
      class={props.class}
      data-testid="search-toggle"
      aria-label="Search"
      aria-expanded={open}
      onClick={() => {
        if (open && searchQuery.value === "") searchOpen.value = false;
        else focusSearch();
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="10.5" cy="10.5" r="6" />
        <path d="M15 15l5.5 5.5" />
      </svg>
    </button>
  );
}
