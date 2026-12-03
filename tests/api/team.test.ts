import { describe, expect, it } from "vitest";
import { Permission, Role, UserStatus } from "../../src/user/enum";
import { inviteSalesRep, login, newAgent, signUpVerified } from "../helpers/api";

// P1-S4 roles and permissions.
describe("team: roles, permissions, deactivation", () => {
  it("only Owner/Admins manage the team", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    expect((await owner.agent.get("/api/v1/users")).status).toBe(200);
    expect((await rep.agent.get("/api/v1/users")).status).toBe(403);
    expect((await rep.agent.post("/api/v1/invitations").send({ email: "x@example.com" })).status).toBe(403);
    expect((await rep.agent.patch("/api/v1/organizations/current").send({ name: "Mine now" })).status).toBe(403);
  });

  it("gives a sales rep extra permissions, and Owner/Admins have them all", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    const res = await owner.agent
      .patch(`/api/v1/users/${rep.user.id}/permissions`)
      .send({ permissions: [Permission.RecordPayments, Permission.ExportData] });
    expect(res.status).toBe(200);
    expect(res.body.data.user.permissions).toEqual([Permission.RecordPayments, Permission.ExportData]);
    expect(owner.user.role).toBe(Role.OwnerAdmin);
    expect((await owner.agent.get("/api/v1/auth/me")).body.data.user.permissions).toEqual(Object.values(Permission));
  });

  it("promotes a rep to Owner/Admin and back", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    expect((await owner.agent.patch(`/api/v1/users/${rep.user.id}/role`).send({ role: Role.OwnerAdmin })).status).toBe(200);
    expect((await rep.agent.get("/api/v1/users")).status).toBe(200);
    expect((await owner.agent.patch(`/api/v1/users/${rep.user.id}/role`).send({ role: Role.SalesRep })).status).toBe(200);
    expect((await rep.agent.get("/api/v1/users")).status).toBe(403);
  });

  it("refuses to remove the last Owner/Admin", async () => {
    const owner = await signUpVerified();
    const res = await owner.agent.patch(`/api/v1/users/${owner.user.id}/role`).send({ role: Role.SalesRep });
    expect(res.status).toBe(409);
    expect((await owner.agent.get("/api/v1/users")).status).toBe(200);
  });

  it("two owners demoting each other at the same moment cannot leave none", async () => {
    const owner = await signUpVerified();
    const second = await inviteSalesRep(owner.agent);
    await owner.agent.patch(`/api/v1/users/${second.user.id}/role`).send({ role: Role.OwnerAdmin });

    const results = await Promise.all([
      owner.agent.patch(`/api/v1/users/${second.user.id}/role`).send({ role: Role.SalesRep }),
      second.agent.patch(`/api/v1/users/${owner.user.id}/role`).send({ role: Role.SalesRep }),
    ]);
    expect(results.map((r) => r.status).filter((s) => s === 200)).toHaveLength(1);
    const team = (await owner.agent.get("/api/v1/users")).status === 200 ? owner : second;
    const users = (await team.agent.get("/api/v1/users")).body.data.users as { role: Role }[];
    expect(users.filter((u) => u.role === Role.OwnerAdmin)).toHaveLength(1);
  });

  it("deactivating signs the person out everywhere at once and blocks login", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    const res = await owner.agent.patch(`/api/v1/users/${rep.user.id}/deactivate`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.status).toBe(UserStatus.Deactivated);
    expect((await rep.agent.get("/api/v1/auth/me")).status).toBe(401);
    expect((await rep.agent.post("/api/v1/auth/refresh")).status).toBe(401);
    expect((await login(newAgent(), rep.email)).status).toBe(403);

    expect((await owner.agent.patch(`/api/v1/users/${rep.user.id}/reactivate`)).status).toBe(200);
    expect((await login(newAgent(), rep.email)).status).toBe(200);
  });

  it("an owner cannot deactivate themselves", async () => {
    const owner = await signUpVerified();
    expect((await owner.agent.patch(`/api/v1/users/${owner.user.id}/deactivate`)).status).toBe(400);
  });

  it("records team changes in the organisation's audit log", async () => {
    const owner = await signUpVerified();
    const rep = await inviteSalesRep(owner.agent);
    await owner.agent.patch(`/api/v1/users/${rep.user.id}/permissions`).send({ permissions: [Permission.VerifyPayments] });
    const events = (await owner.agent.get("/api/v1/audit-events")).body.data.events as { action: string }[];
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(["organization.created", "user.signed_up", "invitation.created", "invitation.accepted", "user.permissions_changed"]),
    );
  });
});
