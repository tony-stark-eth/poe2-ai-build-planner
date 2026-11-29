import { signal } from "@preact/signals";

/** The layout of a phone: the same breakpoint the style sheet uses. */
export const PHONE_QUERY = "(max-width: 640px)";

const query = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(PHONE_QUERY) : null;

export const isPhone = signal(query?.matches ?? false);

query?.addEventListener("change", (e) => {
  isPhone.value = e.matches;
});
