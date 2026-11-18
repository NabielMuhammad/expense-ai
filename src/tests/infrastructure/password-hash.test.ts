import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/infrastructure/auth/password-hash";

describe("Password hashing (scrypt + constant-time verify)", () => {
  it("hashes with unique random salts and verifies matching password", () => {
    const hash1 = hashPassword("SecretPass123!");
    const hash2 = hashPassword("SecretPass123!");

    expect(hash1).not.toBe(hash2);
    expect(hash1.startsWith("scrypt$")).toBe(true);
    expect(verifyPassword("SecretPass123!", hash1)).toBe(true);
    expect(verifyPassword("SecretPass123!", hash2)).toBe(true);
    expect(verifyPassword("WrongPass123!", hash1)).toBe(false);
  });

  it("rejects short passwords on creation and fails closed on malformed hashes", () => {
    expect(() => hashPassword("short")).toThrow(/minimal 8 karakter/i);

    expect(verifyPassword("SecretPass123!", null)).toBe(false);
    expect(verifyPassword("SecretPass123!", undefined)).toBe(false);
    expect(verifyPassword("SecretPass123!", "")).toBe(false);
    expect(verifyPassword("SecretPass123!", "bcrypt$abc$123")).toBe(false);
    expect(verifyPassword("SecretPass123!", "scrypt$onlytwo")).toBe(false);
    expect(verifyPassword("SecretPass123!", "scrypt$salt$not-hex!")).toBe(false);
    expect(verifyPassword("", "scrypt$abc$def0")).toBe(false);
  });
});
