import { createElement } from "react";

import { tokenTypeIcon } from "@/lib/token-display";
import type { TokenType } from "@/lib/api/types";

/**
 * Renders the icon for a token type.
 *
 * Built with `createElement` rather than `const Icon = ...; <Icon />`, which
 * React's static-components lint rule flags: it sees a component identity
 * bound during render, the pattern that silently resets state. Here the
 * lookup returns a stable module-level icon, but expressing it this way keeps
 * that obvious instead of requiring a suppression comment.
 */
export function TokenTypeIcon({
  type,
  className,
}: {
  type: TokenType | string;
  className?: string;
}) {
  return createElement(tokenTypeIcon(type), { className, "aria-hidden": true });
}
