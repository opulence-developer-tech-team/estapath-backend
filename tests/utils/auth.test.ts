import { describe, expect, it } from "vitest";
import config from "../../src/config";
import { authUtil } from "../../src/utils/auth";

// The cost is the two digits after the version: $2b$12$…
const costOf = (hash: string) => Number(hash.split("$")[2]);

describe("authUtil", () => {
  it("the dummy password hash has the same bcrypt cost as real hashes (no login timing leak)", async () => {
    expect(costOf(authUtil.dummyPasswordHash)).toBe(config.auth.bcryptRounds);
    expect(costOf(await authUtil.hashPassword("Any!Passw0rd"))).toBe(config.auth.bcryptRounds);
  });

  it("keyedHash depends on HASH_SECRET, unlike sha256", () => {
    expect(authUtil.keyedHash("123456")).not.toBe(authUtil.sha256("123456"));
    expect(authUtil.keyedHash("123456")).toMatch(/^[0-9a-f]{64}$/);
  });
});
