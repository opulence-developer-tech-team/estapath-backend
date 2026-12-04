import { Types } from "mongoose";
import { PlatformAdmin } from "./entity";
import { PlatformAdminStatus } from "./enum";
import { ICreatePlatformAdminInput, IPlatformAdmin, IPublicPlatformAdmin, ISupportStaffMember } from "./interface";
import { authUtil } from "../utils/auth";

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
