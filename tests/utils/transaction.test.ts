import { beforeEach, describe, expect, it } from "vitest";
import { TestRecord } from "../helpers/models";
import { clearDatabase } from "../helpers/db";
import { transactionUtil } from "../../src/utils/transaction";
import { AppError, DEADLINE_PASSED, LockConflictError } from "../../src/utils/error";
import { requestContext } from "../../src/utils/requestContext";
import { ContextScope } from "../../src/utils/enum";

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

// 14 December (A1): a write that runs past the request's deadline is rolled
// back, never committed after the browser has given up.
describe("transactionUtil and the request deadline", () => {
  beforeEach(clearDatabase);

  const inRequest = <T>(deadlineInMs: number, fn: () => Promise<T>) =>
    requestContext.run({ requestId: "deadline-test", scope: ContextScope.Organization, deadline: Date.now() + deadlineInMs }, fn);

  it("rolls the write back and answers 503 when the deadline passes before the commit", async () => {
    const error = await inRequest(50, () =>
      transactionUtil.run(async (session) => {
        await TestRecord.create([{ name: "late" }], { session });
        await new Promise((resolve) => setTimeout(resolve, 120));
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).status).toBe(503);
    expect((error as AppError).description).toBe(DEADLINE_PASSED);
    expect(await TestRecord.countDocuments()).toBe(0);
  });

  it("commits a write that finishes within the deadline", async () => {
    await inRequest(5_000, () =>
      transactionUtil.run(async (session) => {
        await TestRecord.create([{ name: "on time" }], { session });
      }),
    );
    expect(await TestRecord.countDocuments()).toBe(1);
  });

  it("doesn't retry a conflict once the deadline has passed", async () => {
    let attempts = 0;
    const error = await inRequest(30, () =>
      transactionUtil.run(async (session) => {
        attempts++;
        await TestRecord.create([{ name: "x" }], { session });
        await new Promise((resolve) => setTimeout(resolve, 60));
        throw new LockConflictError("changed by someone else");
      }),
    ).catch((e: unknown) => e);
    expect(attempts).toBe(1);
    expect((error as AppError).status).toBe(503);
    expect(await TestRecord.countDocuments()).toBe(0);
  });
});
