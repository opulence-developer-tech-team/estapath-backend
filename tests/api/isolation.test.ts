import { describe, expect, it } from "vitest";
import { Role } from "../../src/user/enum";
import { inviteSalesRep, signUpVerified, uniqueEmail } from "../helpers/api";

// Spec §13 acceptance: one organisation can never see or change another's data.
describe("tenant isolation over the API", () => {
  it("each organisation sees only its own team, invitations and audit log", async () => {
    const a = await signUpVerified({ organizationName: "Org A" });
    const b = await signUpVerified({ organizationName: "Org B" });
    await inviteSalesRep(a.agent);
    await b.agent.post("/api/v1/invitations").send({ email: uniqueEmail("rep") });

    const teamA = (await a.agent.get("/api/v1/users")).body.data.users as { email: string }[];
    expect(teamA).toHaveLength(2);
    expect(teamA.map((u) => u.email)).not.toContain(b.email);

    expect((await a.agent.get("/api/v1/invitations")).body.data.invitations).toHaveLength(0);
    const eventsA = (await a.agent.get("/api/v1/audit-events")).body.data.events as { organizationId: string }[];
    expect(eventsA.every((e) => e.organizationId === a.organization.id)).toBe(true);
    expect((await a.agent.get("/api/v1/organizations/current")).body.data.organization.name).toBe("Org A");
  });

  it("an owner cannot change another organisation's users or invitations by id", async () => {
    const a = await signUpVerified();
    const b = await signUpVerified();
    const repB = await inviteSalesRep(b.agent);
    const pending = await b.agent.post("/api/v1/invitations").send({ email: uniqueEmail("rep") });
    const invitationB = pending.body.data.invitation.id;

    expect((await a.agent.patch(`/api/v1/users/${repB.user.id}/role`).send({ role: Role.OwnerAdmin })).status).toBe(404);
    expect((await a.agent.patch(`/api/v1/users/${repB.user.id}/deactivate`)).status).toBe(404);
    expect((await a.agent.patch(`/api/v1/users/${b.user.id}/permissions`).send({ permissions: [] })).status).toBe(404);
    expect((await a.agent.post(`/api/v1/invitations/${invitationB}/resend`)).status).toBe(404);
    expect((await a.agent.patch(`/api/v1/invitations/${invitationB}/revoke`)).status).toBe(404);

    // Still intact in B.
    expect((await repB.agent.get("/api/v1/auth/me")).status).toBe(200);
    expect((await b.agent.get("/api/v1/invitations")).body.data.invitations).toHaveLength(1);
  });
});
