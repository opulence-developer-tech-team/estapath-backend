import { describe, expect, it } from "vitest";
import { Role, UserStatus } from "../../src/user/enum";
import { acceptInvitation, invitationTokenFor, inviteSalesRep, latestEmail, newAgent, signUpVerified, uniqueEmail } from "../helpers/api";
import { Invitation } from "../../src/invitation/entity";
import { authUtil } from "../../src/utils/auth";
import { UnscopedReason } from "../../src/utils/enum";

// P1-S5 invite a sales rep.
describe("invitations", () => {
  it("an invited rep opens the link, sets a password and is signed in", async () => {
    const owner = await signUpVerified({ organizationName: "Lekki Gardens Ltd" });
    const email = uniqueEmail("rep");
    const invited = await owner.agent.post("/api/v1/invitations").send({ email, firstName: "Tunde" });
    expect(invited.status).toBe(201);
    expect((await latestEmail(email))?.subject).toContain("Lekki Gardens Ltd");

    const token = await invitationTokenFor(email);
    const preview = await newAgent().get(`/api/v1/invitations/accept/${token}`);
    expect(preview.body.data.invitation).toMatchObject({ email, role: Role.SalesRep, organizationName: "Lekki Gardens Ltd" });

    const rep = newAgent();
    const accepted = await acceptInvitation(rep, token);
    expect(accepted.status).toBe(201);
    expect(accepted.body.data.user).toMatchObject({ email, role: Role.SalesRep, status: UserStatus.Active, emailVerified: true });
    expect(accepted.body.data.organization.id).toBe(owner.organization.id);
    expect((await rep.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("a link works once", async () => {
    const owner = await signUpVerified();
    const email = uniqueEmail("rep");
    await owner.agent.post("/api/v1/invitations").send({ email });
    const token = await invitationTokenFor(email);
    expect((await acceptInvitation(newAgent(), token)).status).toBe(201);
    // A1 (14 December 2026): within the repeat window the same link and
    // password sign the person in again (the first answer may have been
    // lost); once the window is over the link is used up.
    expect((await acceptInvitation(newAgent(), token)).status).toBe(201);
    await Invitation.updateOne({ tokenHash: authUtil.sha256(token) }, { $set: { acceptedAt: new Date(Date.now() - 11 * 60_000) } }).setOptions({ unscoped: UnscopedReason.InvitationAcceptance });
    expect((await acceptInvitation(newAgent(), token)).status).toBe(410);
    expect((await newAgent().get(`/api/v1/invitations/accept/${token}`)).status).toBe(410);
  });

  it("refuses inviting an email that already has an account, in any organisation (correction 9)", async () => {
    const other = await signUpVerified();
    const owner = await signUpVerified();
    const res = await owner.agent.post("/api/v1/invitations").send({ email: other.email });
    expect(res.status).toBe(409);
    expect(res.body.description).toMatch(/already/i);
  });

  it("refuses a second pending invitation; resend issues a new link and kills the old one", async () => {
    const owner = await signUpVerified();
    const email = uniqueEmail("rep");
    const first = await owner.agent.post("/api/v1/invitations").send({ email });
    const oldToken = await invitationTokenFor(email);
    expect((await owner.agent.post("/api/v1/invitations").send({ email })).status).toBe(409);

    const resent = await owner.agent.post(`/api/v1/invitations/${first.body.data.invitation.id}/resend`);
    expect(resent.status).toBe(200);
    const newToken = await invitationTokenFor(email);
    expect(newToken).not.toBe(oldToken);
    expect((await acceptInvitation(newAgent(), oldToken)).status).toBe(410);
    expect((await acceptInvitation(newAgent(), newToken)).status).toBe(201);
  });

  it("a revoked invitation cannot be accepted", async () => {
    const owner = await signUpVerified();
    const email = uniqueEmail("rep");
    const invited = await owner.agent.post("/api/v1/invitations").send({ email });
    const token = await invitationTokenFor(email);
    expect((await owner.agent.patch(`/api/v1/invitations/${invited.body.data.invitation.id}/revoke`)).status).toBe(200);
    expect((await acceptInvitation(newAgent(), token)).status).toBe(410);
  });

  it("lists pending invitations only", async () => {
    const owner = await signUpVerified();
    await inviteSalesRep(owner.agent);
    const pendingEmail = uniqueEmail("rep");
    await owner.agent.post("/api/v1/invitations").send({ email: pendingEmail });
    const list = (await owner.agent.get("/api/v1/invitations")).body.data.invitations as { email: string }[];
    expect(list.map((i) => i.email)).toEqual([pendingEmail]);
  });

  it("an unknown token is refused", async () => {
    expect((await newAgent().get(`/api/v1/invitations/accept/${"a".repeat(43)}`)).status).toBe(410);
  });
});
