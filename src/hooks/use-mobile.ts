import * as React from "react"

const MOBILE_BREAKPOINT = 768

const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribe(onStoreChange: () => void) {
  const mql = window.matchMedia(QUERY)
  mql.addEventListener("change", onStoreChange)
  return () => mql.removeEventListener("change", onStoreChange)
}

function getSnapshot() {
  return window.matchMedia(QUERY).matches
}

// There is no viewport on the server, so assume desktop and let the first
// client render correct it.
function getServerSnapshot() {
  return false
}

/**
 * Deviates from the stock shadcn implementation, which seeded state with a
 * setState() inside an effect — that trips `react-hooks/set-state-in-effect`
 * and costs an extra render on mount. `useSyncExternalStore` is the intended
 * React 18+ way to read an external browser value while staying SSR-safe.
 */
export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
