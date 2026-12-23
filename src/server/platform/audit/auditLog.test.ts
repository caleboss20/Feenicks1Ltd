import { describe, expect, it } from "vitest";
import { removeSecrets } from "./auditLog";

describe("removeSecrets", () => {
  it("removes passwords, PINs, codes and tokens at every level", () => {
    expect(
      removeSecrets({
        amountPesewas: 50000,
        password: "hunter2",
        newPin: "1234",
        verificationCode: "482917",
        nested: { accessToken: "abc", network: "mtn" },
        list: [{ otp: "111111", note: "kept" }],
      }),
    ).toEqual({
      amountPesewas: 50000,
      password: "[removed]",
      newPin: "[removed]",
      verificationCode: "[removed]",
      nested: { accessToken: "[removed]", network: "mtn" },
      list: [{ otp: "[removed]", note: "kept" }],
    });
  });

  it("stops at a safe depth instead of following endless nesting", () => {
    const deep = { a: { b: { c: { d: { e: { f: "too deep" } } } } } };
    expect(JSON.stringify(removeSecrets(deep))).not.toContain("too deep");
  });

  it("keeps plain values as they are", () => {
    expect(removeSecrets("hello")).toBe("hello");
    expect(removeSecrets(42)).toBe(42);
    expect(removeSecrets(null)).toBeNull();
  });
});
