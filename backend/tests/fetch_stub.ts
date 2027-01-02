/** Replace fetch for the duration of `run`, so tests never reach the network. */
export async function withFetch(
  respond: (url: string, init?: RequestInit) => Response | Promise<Response>,
  run: () => Promise<void>
): Promise<void> {
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
    Promise.resolve().then(() => respond(input instanceof Request ? input.url : String(input), init))
  ) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
  }
}

/** Set environment variables for the duration of `run`, then restore them. */
export async function withEnv(vars: Record<string, string>, run: () => Promise<void>): Promise<void> {
  const previous = Object.keys(vars).map((key) => [key, Deno.env.get(key)] as const);
  for (const [key, value] of Object.entries(vars)) Deno.env.set(key, value);
  try {
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}
