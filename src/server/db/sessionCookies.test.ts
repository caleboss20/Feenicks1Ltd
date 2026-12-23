import { describe, expect, it } from "vitest";
import { sessionCookieOptions } from "./sessionCookies";

describe("sessionCookieOptions", () => {
  const remembered = { path: "/", maxAge: 400 * 24 * 60 * 60, httpOnly: true };

  it("keeps the expiry when 'Remember me' was ticked", () => {
    expect(sessionCookieOptions(remembered, false)).toEqual(remembered);
  });

  it("drops the expiry when it wasn't, so the cookie ends with the browser", () => {
    expect(sessionCookieOptions({ ...remembered, expires: new Date() }, true)).toEqual({ path: "/", httpOnly: true });
  });
});
