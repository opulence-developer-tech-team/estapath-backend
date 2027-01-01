import { Types } from "mongoose";
import { PlatformAdmin } from "./entity";
import { FirstHourMoment, PlatformAdminStatus } from "./enum";
import { FIRST_HOUR_ACTIONS, FIRST_HOUR_DAYS } from "./constants";
import { ICreatePlatformAdminInput, IFirstHour, IPlatformAdmin, IPublicPlatformAdmin, ISupportStaffMember } from "./interface";
import { authUtil } from "../utils/auth";
import { requestContext } from "../utils/requestContext";
import { auditEventService } from "../auditEvent/service";
import { AuditAction } from "../auditEvent/enum";
import { IOrganization } from "../organization/interface";
import { OrganizationCreatedVia } from "../organization/enum";

class PlatformAdminService {
  public async createPlatformAdmin({ password, ...rest }: ICreatePlatformAdminInput) {
    const passwordHash = await authUtil.hashPassword(password);
    return PlatformAdmin.create({ ...rest, passwordHash });
  }

  public async findByEmail(email: string, withPassword = false) {
    const query = PlatformAdmin.findOne({ email: email.toLowerCase() });
    return withPassword ? query.select("+passwordHash") : query;
  }

  public async findById(id: Types.ObjectId | string) {
    return PlatformAdmin.findById(id);
  }

  public async listActiveStaff(): Promise<ISupportStaffMember[]> {
    const admins = await PlatformAdmin.find({ status: PlatformAdminStatus.Active }).sort({ firstName: 1 }).lean();
    return admins.map((admin) => ({ id: String(admin._id), name: `${admin.firstName} ${admin.lastName}` }));
  }

  public async namesByIds(ids: Types.ObjectId[]) {
    if (ids.length === 0) return new Map<string, string>();
    const admins = await PlatformAdmin.find({ _id: { $in: ids } }).select("firstName lastName").lean();
    return new Map(admins.map((admin) => [String(admin._id), `${admin.firstName} ${admin.lastName}`.trim()]));
  }

  public async isActive(id: Types.ObjectId | string) {
    return Boolean(await PlatformAdmin.exists({ _id: id, status: PlatformAdminStatus.Active }));
  }

  public async recordLogin(admin: IPlatformAdmin) {
    admin.lastLoginAt = new Date();
    return admin.save();
  }

  public async firstHour(organization: Pick<IOrganization, "_id" | "createdAt" | "createdVia">): Promise<IFirstHour> {
    const { createdAt } = organization;
    const until = new Date(createdAt.getTime() + FIRST_HOUR_DAYS * 86_400_000);
    const madeByStaff = organization.createdVia === OrganizationCreatedVia.PlatformAdmin;
    const moments = Object.values(FirstHourMoment);
    const actions = [...moments.map((moment) => FIRST_HOUR_ACTIONS[moment]), ...(madeByStaff ? [AuditAction.InvitationAccepted] : [])];
    const times = await requestContext.runInOrganization(organization._id, async () => auditEventService.firstTimes(actions, createdAt, until), { readOnly: true });
    return {
      createdAt,
      madeByStaff,
      startedAt: madeByStaff ? times.get(AuditAction.InvitationAccepted) ?? null : createdAt,
      moments: moments.map((moment) => ({ moment, at: times.get(FIRST_HOUR_ACTIONS[moment]) ?? null })),
      days: FIRST_HOUR_DAYS,
      isOver: until.getTime() <= Date.now(),
    };
  }

  public toPublic(admin: Pick<IPlatformAdmin, "_id" | "email" | "firstName" | "lastName" | "role">): IPublicPlatformAdmin {
    return {
      id: String(admin._id),
      email: admin.email,
      firstName: admin.firstName,
      lastName: admin.lastName,
      role: admin.role,
    };
  }
}

export const platformAdminService = new PlatformAdminService();
