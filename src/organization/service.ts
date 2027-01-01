import { ClientSession, Types } from "mongoose";
import { utils } from "../utils";
import { marketConfig } from "../config/market";
import { Organization } from "./entity";
import { OrganizationStatus } from "./enum";
import { ICreateOrganizationInput, IOrganization, IOrganizationSettings, IPublicOrganization, IUpdateOrganizationInput, IUpdateOrganizationSettingsInput } from "./interface";

class OrganizationService {
  public async createOrganization(input: ICreateOrganizationInput, session?: ClientSession) {
    const [organization] = await Organization.create([input], { session });
    return organization;
  }

  public async findById(id: Types.ObjectId | string, session?: ClientSession) {
    return Organization.findById(id).session(session ?? null);
  }

  // For the demo seed, which knows its organisations by name.
  public async findByName(name: string) {
    return Organization.findOne({ name });
  }

  public async namesByIds(ids: Types.ObjectId[]) {
    if (ids.length === 0) return new Map<string, string>();
    const organizations = await Organization.find({ _id: { $in: ids } }).select("name").lean();
    return new Map(organizations.map((organization) => [String(organization._id), organization.name]));
  }

  public async deleteOrganization(id: Types.ObjectId, session: ClientSession) {
    await Organization.deleteOne({ _id: id }, { session });
  }

  public async updateOrganization(id: Types.ObjectId, update: IUpdateOrganizationInput, session?: ClientSession) {
    return Organization.findByIdAndUpdate(id, { $set: update }, { returnDocument: "after", runValidators: true, session });
  }

  // Settings live under settings.*: only the named ones change.
  // Values left undefined are not changed; null removes the setting.
  public async updateSettings(id: Types.ObjectId, update: Partial<Record<keyof IOrganizationSettings, unknown>>, session?: ClientSession) {
    const entries = Object.entries(update).filter(([, value]) => value !== undefined);
    const set = Object.fromEntries(entries.filter(([, value]) => value !== null).map(([key, value]) => [`settings.${key}`, value]));
    const unset = Object.fromEntries(entries.filter(([, value]) => value === null).map(([key]) => [`settings.${key}`, 1]));
    return Organization.findByIdAndUpdate(id, { ...(Object.keys(set).length && { $set: set }), ...(Object.keys(unset).length && { $unset: unset }) }, { returnDocument: "after", runValidators: true, session });
  }

  public async setStatus(id: Types.ObjectId, status: OrganizationStatus, reason: string | undefined, session?: ClientSession) {
    const update =
      status === OrganizationStatus.Suspended
        ? { $set: { status, suspendedAt: new Date(), suspendedReason: reason } }
        : { $set: { status }, $unset: { suspendedAt: 1, suspendedReason: 1 } };
    return Organization.findByIdAndUpdate(id, update, { returnDocument: "after", session });
  }

  // The per-organisation team lock (see teamVersion in entity.ts).
  public async bumpTeamVersion(id: Types.ObjectId, session: ClientSession) {
    await Organization.updateOne({ _id: id }, { $inc: { teamVersion: 1 } }, { session });
  }

  // Newest first; `search` matches anywhere in the name, ignoring case.
  public async listOrganizations(limit: number, skip: number, search = "") {
    const filter = search ? { name: { $regex: utils.escapeRegex(search), $options: "i" } } : {};
    const [organizations, total] = await Promise.all([
      Organization.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      Organization.countDocuments(filter),
    ]);
    return { organizations, total };
  }

  public toPublic(organization: Pick<IOrganization, "_id" | "name" | "country" | "currency" | "timezone" | "locale" | "status" | "currencyLockedAt" | "createdAt" | "setup"> & { settings?: Partial<IOrganizationSettings> }): IPublicOrganization {
    return {
      id: String(organization._id),
      name: organization.name,
      country: organization.country,
      currency: organization.currency,
      timezone: organization.timezone,
      locale: organization.locale,
      // For phone fields' "e.g." placeholder (UI-M B4).
      phoneExample: marketConfig.get(organization.country)?.phoneExample,
      status: organization.status,
      currencyLocked: Boolean(organization.currencyLockedAt),
      requireDifferentVerifier: Boolean(organization.settings?.requireDifferentVerifier),
      salesPhoneE164: organization.settings?.salesPhoneE164 ?? null,
      address: organization.settings?.address ?? null,
      registrationNumber: organization.settings?.registrationNumber ?? null,
      logoId: organization.settings?.logoFileId ? String(organization.settings.logoFileId) : null,
      settingUp: Boolean(organization.setup && !organization.setup.finishedAt),
      createdAt: organization.createdAt,
    };
  }
}

export const organizationService = new OrganizationService();
