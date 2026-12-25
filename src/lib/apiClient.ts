/**
 * apiClient: how the …Service.ts files call our own API when demo mode is off.
 *
 * In simple words: one small helper that sends a request to our server and
 * hands back its answer, `{ ok: true, … }` or `{ ok: false, message }`, the
 * same shapes the screens already use. If the network fails or the answer is
 * strange, it gives a calm "Something went wrong" instead of crashing.
 *
 * The login cookie travels by itself (same site, httpOnly), so this file never
 * sees or stores a session.
 */

export type ApiFailure = { ok: false; message: string };
export type ApiResult<Data extends object = object> = ({ ok: true } & Data) | ApiFailure;

const SOMETHING_WENT_WRONG: ApiFailure = { ok: false, message: "Something went wrong. Please try again in a moment." };

/** GETs one of our routes, e.g. getFromApi("/api/me"). Never cached (the server says no-store too). */
export function getFromApi<Data extends object = object>(path: string): Promise<ApiResult<Data>> {
  return callApi<Data>(path, { method: "GET", credentials: "same-origin", cache: "no-store" });
}

/** POSTs JSON to one of our routes, e.g. postToApi("/api/auth/login", { email, password, remember }). */
export async function postToApi<Data extends object = object>(path: string, body?: unknown): Promise<ApiResult<Data>> {
  return callApi<Data>(path, {
    method: "POST",
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function callApi<Data extends object>(path: string, init: RequestInit): Promise<ApiResult<Data>> {
  try {
    const response = await fetch(path, init);
    const answer: unknown = await response.json();
    if (answer && typeof answer === "object" && "ok" in answer) {
      if (answer.ok === true) return answer as ApiResult<Data>;
      if (answer.ok === false && "message" in answer && typeof answer.message === "string") {
        // An unexpected error carries a reference the user can quote to support (docs part 2, 2.15).
        const reference = "reference" in answer && typeof answer.reference === "string" ? answer.reference : null;
        return { ok: false, message: reference ? `${answer.message} (ref ${reference})` : answer.message };
      }
    }
    return SOMETHING_WENT_WRONG;
  } catch {
    return SOMETHING_WENT_WRONG;
  }
}
