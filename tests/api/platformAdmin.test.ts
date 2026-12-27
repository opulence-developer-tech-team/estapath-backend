import { describe, expect, it } from "vitest";
import { CookieName } from "../../src/utils/enum";
import { OrganizationStatus } from "../../src/organization/enum";
import { PlatformAdminRole } from "../../src/platformAdmin/enum";
import { PlatformAdminRouter } from "../../src/platformAdmin/router";
import { Organization } from "../../src/organization/entity";
import { AuditEvent } from "../../src/auditEvent/entity";
import { AuditScope } from "../../src/auditEvent/enum";
import { requestContext } from "../../src/utils/requestContext";
import { Role } from "../../src/user/enum";
import {
  acceptInvitation,
  cookieFrom,
  invitationTokenFor,
  login,
  newAgent,
  PASSWORD,
  signedInPlatformAdmin,
  signUpVerified,
  uniqueEmail,
} from "../helpers/api";

// P1-S7 platform admin, and support access (Q17).
describe("platform admin", () => {
  it("signs in with its own cookies, separate from organisation users", async () => {
    const { email } = await signedInPlatformAdmin();
    const res = await newAgent().post("/api/v1/platform-admin/auth/login").send({ email, password: PASSWORD });
    expect(cookieFrom(res, CookieName.PlatformAccessToken)).toBeTruthy();
    expect(cookieFrom(res, CookieName.AccessToken)).toBeUndefined();
    // A platform admin is not an organisation user.
    expect((await login(newAgent(), email)).status).toBe(401);
  });

  it("an organisation user's cookie does not open platform routes, and the reverse", async () => {
    const owner = await signUpVerified();
    const admin = await signedInPlatformAdmin();
    expect((await owner.agent.get("/api/v1/platform-admin/organizations")).status).toBe(401);
    expect((await admin.agent.get("/api/v1/users")).status).toBe(401);
  });

  it("lists organisations and checks system health", async () => {
    const owner = await signUpVerified({ organizationName: "Listed Estates" });
    const admin = await signedInPlatformAdmin();
    const list = await admin.agent.get("/api/v1/platform-admin/organizations");
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body.data)).toContain(owner.organization.id);
    const health = await admin.agent.get("/api/v1/platform-admin/health");
    expect(health.status).toBe(200);
  });

  it("creates an organisation for a developer and invites its owner", async () => {
    const admin = await signedInPlatformAdmin();
    const ownerEmail = uniqueEmail("owner");
    const res = await admin.agent
      .post("/api/v1/platform-admin/organizations")
      .send({ name: "Onboarded Homes", country: "NG", ownerEmail, ownerFirstName: "Kemi" });
    expect(res.status).toBe(201);
    expect(res.body.data.organization).toMatchObject({ name: "Onboarded Homes", currency: "NGN", timezone: "Africa/Lagos" });

    const owner = newAgent();
    const accepted = await acceptInvitation(owner, await invitationTokenFor(ownerEmail), "Kemi");
    expect(accepted.status).toBe(201);
    expect(accepted.body.data.user.role).toBe(Role.OwnerAdmin);
    expect((await owner.get("/api/v1/users")).status).toBe(200);
  });

  // P1-QA: the console showed only the first 25 organisations, with no way
  // to reach older ones; once there were more, an admin couldn't find
  // (or suspend) them. The list is now searchable and paged.
  it("finds an organisation beyond the first page by name, and pages through the rest", async () => {
    const admin = await signedInPlatformAdmin();
    const tag = Date.now().toString(36);
    const create = (name: string) =>
      admin.agent.post("/api/v1/platform-admin/organizations").send({ name, country: "NG", ownerEmail: uniqueEmail("pg") });
    expect((await create(`Needle Homes ${tag}`)).status).toBe(201);
    for (let i = 0; i < 25; i += 1) expect((await create(`Hay ${tag} ${i}`)).status).toBe(201);

    const firstPage = await admin.agent.get("/api/v1/platform-admin/organizations");
    expect(firstPage.body.data.organizations).toHaveLength(firstPage.body.data.pageSize);
    expect(JSON.stringify(firstPage.body.data.organizations)).not.toContain(`Needle Homes ${tag}`);
    const secondPage = await admin.agent.get("/api/v1/platform-admin/organizations?page=2");
    expect(JSON.stringify(secondPage.body.data.organizations)).toContain(`Needle Homes ${tag}`);

    const found = await admin.agent.get(`/api/v1/platform-admin/organizations?search=${encodeURIComponent(`needle homes ${tag}`)}`);
    expect(found.body.data.total).toBe(1);
    expect(found.body.data.organizations[0].name).toBe(`Needle Homes ${tag}`);
    // Typed text is matched literally, not as a pattern.
    const pattern = await admin.agent.get(`/api/v1/platform-admin/organizations?search=${encodeURIComponent(`Needle.* ${tag}`)}`);
    expect(pattern.body.data.total).toBe(0);
    expect((await admin.agent.get("/api/v1/platform-admin/organizations?page=0")).status).toBe(400);
  });

  it("suspending an organisation blocks its users at once; reactivating restores them", async () => {
    const owner = await signUpVerified();
    const admin = await signedInPlatformAdmin();
    const id = owner.organization.id;

    const suspended = await admin.agent.patch(`/api/v1/platform-admin/organizations/${id}/suspend`).send({ reason: "Unpaid invoice" });
    expect(suspended.status).toBe(200);
    expect(suspended.body.data.organization.status).toBe(OrganizationStatus.Suspended);
    expect((await owner.agent.get("/api/v1/auth/me")).status).toBe(403);
    expect((await login(newAgent(), owner.email)).status).toBe(403);

    expect((await admin.agent.patch(`/api/v1/platform-admin/organizations/${id}/reactivate`)).status).toBe(200);
    expect((await owner.agent.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("platform audit events show platform actions only", async () => {
    const admin = await signedInPlatformAdmin();
    await admin.agent
      .post("/api/v1/platform-admin/organizations")
      .send({ name: "Audit Homes", country: "NG", ownerEmail: uniqueEmail("owner") });
    const res = await admin.agent.get("/api/v1/platform-admin/audit-events");
    expect(res.status).toBe(200);
    expect((res.body.data.events as { scope: string }[]).every((e) => e.scope === "platform")).toBe(true);
  });
});

// The owner, 27 December 2026: support staff look, they don't change.
describe("the support role reads only", () => {
  const BASE = "/api/v1/platform-admin";
  // Everything the router serves once signed in, read from the router itself:
  // a route added later is in here without anybody remembering it.
  const layers = PlatformAdminRouter.stack as unknown as { route?: { path: string; methods: Record<string, boolean> } }[];
  const signedInFrom = layers.findIndex((layer) => !layer.route);
  const routes = layers.slice(signedInFrom).flatMap(({ route }) => (route ? Object.keys(route.methods).map((method) => ({ method, path: route.path })) : []));
  const changing = routes.filter(({ method }) => method !== "get");
  const send = (agent: ReturnType<typeof newAgent>, method: string, url: string) => (agent as unknown as Record<string, (url: string) => ReturnType<typeof agent.post>>)[method](url);

  const state = async (id: string) => ({
    organizations: await Organization.countDocuments(),
    organization: await Organization.findById(id).lean(),
    events: await requestContext.runAsPlatform(async () => await AuditEvent.countDocuments({ scope: AuditScope.Platform })),
  });

  it("finds the routes that change something", () => expect(changing.length).toBeGreaterThanOrEqual(4));

  it("every route that changes something answers 403, and nothing is written", async () => {
    const owner = await signUpVerified();
    const id = owner.organization.id;
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    const before = await state(id);
    for (const { method, path } of changing) {
      const res = await send(support.agent, method, BASE + path.replace(/:\w+/g, id)).send({
        name: "Not Allowed Homes", country: "NG", ownerEmail: uniqueEmail("no"), ownerFirstName: "No", reason: "Not allowed", monthlyAllowanceUsd: 9000,
      });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
    expect(await state(id)).toEqual(before);
    expect((await owner.agent.get("/api/v1/auth/me")).status).toBe(200);
  });

  it("a changing route nobody has thought about is refused too", async () => {
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    const admin = await signedInPlatformAdmin();
    for (const method of ["post", "put", "patch", "delete"]) {
      expect((await send(support.agent, method, `${BASE}/added-later`)).status, method).toBe(403);
      expect((await send(admin.agent, method, `${BASE}/added-later`)).status, method).toBe(404);
    }
  });

  it("keeps the organisation list, health, the activity log, its own grants and the team under a grant", async () => {
    const owner = await signUpVerified();
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    for (const path of ["/auth/me", "/organizations", "/health", "/audit-events", "/support/grants"]) expect((await support.agent.get(BASE + path)).status, path).toBe(200);
    await owner.agent.post("/api/v1/support-access/grants").send({ platformAdminId: support.id, reason: "Help" });
    expect((await support.agent.get(`${BASE}/support/organizations/${owner.organization.id}/team`)).status).toBe(200);
  });
});

describe("support access (Q17)", () => {
  it("without a grant, support cannot see an organisation", async () => {
    const owner = await signUpVerified();
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    expect((await support.agent.get(`/api/v1/platform-admin/support/organizations/${owner.organization.id}/team`)).status).toBe(403);
  });

  it("a grant names one staff member, is read-only, audited and revocable", async () => {
    const owner = await signUpVerified();
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    const colleague = await signedInPlatformAdmin(PlatformAdminRole.Support);
    const teamUrl = `/api/v1/platform-admin/support/organizations/${owner.organization.id}/team`;

    const staff = await owner.agent.get("/api/v1/support-access/staff");
    expect((staff.body.data.staff as { id: string }[]).map((s) => s.id)).toContain(support.id);

    const granted = await owner.agent.post("/api/v1/support-access/grants").send({ platformAdminId: support.id, reason: "Help with import" });
    expect(granted.status).toBe(201);
    const grant = granted.body.data.grant;
    const hours = (new Date(grant.expiresAt).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(71);
    expect(hours).toBeLessThanOrEqual(72);

    expect((await support.agent.get(teamUrl)).status).toBe(200);
    expect((await colleague.agent.get(teamUrl)).status).toBe(403);

    const activity = (await owner.agent.get("/api/v1/support-access/activity")).body.data.events as { action: string }[];
    expect(activity.map((e) => e.action)).toEqual(expect.arrayContaining(["support_access.granted", "support_access.request"]));

    expect((await owner.agent.patch(`/api/v1/support-access/grants/${grant.id}/revoke`)).status).toBe(200);
    expect((await support.agent.get(teamUrl)).status).toBe(403);
  });

  it("a grant must name a staff member and may not exceed 30 days", async () => {
    const owner = await signUpVerified();
    const support = await signedInPlatformAdmin(PlatformAdminRole.Support);
    expect((await owner.agent.post("/api/v1/support-access/grants").send({ reason: "Help" })).status).toBe(400);
    expect(
      (await owner.agent.post("/api/v1/support-access/grants").send({ platformAdminId: support.id, reason: "Help", durationHours: 721 })).status,
    ).toBe(400);
    expect(
      (await owner.agent.post("/api/v1/support-access/grants").send({ platformAdminId: support.id, reason: "Help", durationHours: 720 })).status,
    ).toBe(201);
  });
});
