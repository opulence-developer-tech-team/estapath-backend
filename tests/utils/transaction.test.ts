import { beforeEach, describe, expect, it } from "vitest";
import { TestRecord } from "../helpers/models";
import { clearDatabase } from "../helpers/db";
import { transactionUtil } from "../../src/utils/transaction";
import { AppError, LockConflictError } from "../../src/utils/error";

describe("transactionUtil.run", () => {
  beforeEach(clearDatabase);

  it("commits every write together", async () => {
    await transactionUtil.run(async (session) => {
      await TestRecord.create([{ name: "a" }, { name: "b" }], { session, ordered: true });
    });
    expect(await TestRecord.countDocuments()).toBe(2);
  });

  it("rolls every write back when fn throws", async () => {
    await expect(
      transactionUtil.run(async (session) => {
        await TestRecord.create([{ name: "a" }], { session });
        throw new AppError(400, "stop");
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect(await TestRecord.countDocuments()).toBe(0);
  });

  it("re-runs fn after a lock conflict and commits the successful attempt only", async () => {
    let attempts = 0;
    await transactionUtil.run(async (session) => {
      attempts++;
      await TestRecord.create([{ name: `attempt ${attempts}` }], { session });
      if (attempts < 3) throw new LockConflictError("changed by someone else");
    });
    expect(attempts).toBe(3);
    expect((await TestRecord.find().lean()).map((r) => r.name)).toEqual(["attempt 3"]);
  });

  it("gives up after five attempts with a 409, writing nothing (correction 6)", async () => {
    let attempts = 0;
    const error = await transactionUtil
      .run(async (session) => {
        attempts++;
        await TestRecord.create([{ name: "x" }], { session });
        throw new LockConflictError("always conflicting");
      })
      .catch((e: unknown) => e);
    expect(attempts).toBe(5);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(409);
    expect(await TestRecord.countDocuments()).toBe(0);
  });
});
