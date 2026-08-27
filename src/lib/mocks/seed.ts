import seedTokens from "@mocks/data/tokens.json";
import seedEvents from "@mocks/data/events.json";

import type { Token, TriggerEvent } from "@/lib/api/types";

/**
 * In-memory mock database.
 *
 * Note the shape: data is keyed BY USER ID rather than every token carrying an
 * `ownerId` field. That is deliberate. It means a token can only ever be
 * reached by first naming a user, so there is no code path where the api layer
 * "forgets" to filter — the isolation is structural instead of a `.filter()`
 * someone could delete. It also keeps the `Token` type in the public contract
 * free of ownership fields the client has no business seeing.
 *
 * State lives in module scope, so it survives client-side navigation but resets
 * on a full page reload. Good enough for mock data; the real store is Person
 * A's DynamoDB/Postgres.
 */

type UserScoped<T> = Record<string, T[]>;

/**
 * `import`ing JSON widens literal unions to `string` (e.g. `status` becomes
 * `string`, not `"armed" | "triggered" | "disabled"`), so a cast is needed to
 * get back to the contract types. The cast is only as trustworthy as the
 * hand-authored JSON — if the seed files grow much beyond this, validate them
 * with a zod schema at load time instead.
 */
const initialTokens = seedTokens as unknown as UserScoped<Token>;
const initialEvents = seedEvents as unknown as UserScoped<TriggerEvent>;

// structuredClone so mutations (deploying a token, disabling one) never write
// back into the imported module object, which is shared across the process.
let tokenStore: UserScoped<Token> = structuredClone(initialTokens);
let eventStore: UserScoped<TriggerEvent> = structuredClone(initialEvents);

export function getUserTokens(userId: string): Token[] {
  return tokenStore[userId] ?? [];
}

export function setUserTokens(userId: string, tokens: Token[]): void {
  tokenStore[userId] = tokens;
}

export function getUserEvents(userId: string): TriggerEvent[] {
  return eventStore[userId] ?? [];
}

/** Restore the pristine seed data. Useful for tests and manual demo resets. */
export function resetMockStore(): void {
  tokenStore = structuredClone(initialTokens);
  eventStore = structuredClone(initialEvents);
}
