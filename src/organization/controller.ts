import { Response } from "express";
import { unitService } from "../unit/service";
import { CustomRequest } from "../utils/interface";
import { MessageResponse } from "../utils/enum";
import { utils } from "../utils";
import { transactionUtil } from "../utils/transaction";
import { companyLogoService } from "./logo";
import { organizationService } from "./service";
import { IUpdateOrganizationInput, IUpdateOrganizationSettingsInput } from "./interface";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { marketConfig } from "../config/market";
import { AppError } from "../utils/error";
import { phoneUtil } from "../utils/phone";
import { IOrganizationMarket } from "../market/interface";

class OrganizationController {
  public async getCurrent(req: CustomRequest, res: Response) {
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisation fetched successfully.",
      data: { organization: organizationService.toPublic(req.organization!) },
    });
  }

  // What the estate and property information screens offer as choices.
  public async getMarket(req: CustomRequest, res: Response) {
    const market = marketConfig.get(req.organization!.country);
    if (!market) throw new AppError(404, "This organisation's market is not configured.");
    const data: IOrganizationMarket = {
      country: market.country,
      name: market.name,
      currency: market.currency,
      locale: market.locale,
      phoneExample: market.phoneExample,
      dateOrder: market.dateOrder,
      regions: market.regions,
      sizeUnits: market.sizeUnits,
      titleDocuments: market.titleDocuments,
      buyerQuestions: market.buyerQuestions,
      paymentMethods: market.paymentMethods,
    };
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Market fetched successfully.",
      data: { market: data },
    });
  }

  public async updateCurrent(req: CustomRequest, res: Response) {
    const body: IUpdateOrganizationInput = req.body;
    const organization = req.organization!;

    // The currency is fixed from the first sale on (Phase 4).
    if (body.currency && body.currency !== organization.currency && organization.currencyLockedAt) {
      return utils.customResponse({
        status: 409,
        res,
        message: MessageResponse.Error,
        description: "The currency cannot change after the first sale.",
        data: null,
      });
    }

    // Unit prices are stored in the organisation's currency.
    if (body.currency && body.currency !== organization.currency && (await unitService.anyPriced())) {
      return utils.customResponse({
        status: 409,
        res,
        message: MessageResponse.Error,
        description: "The currency cannot change once units have prices.",
        data: null,
      });
    }

    const updated = await transactionUtil.run(async (session) => {
      const result = await organizationService.updateOrganization(organization._id, body, session);
      await auditEventService.record(
        { action: AuditAction.OrganizationUpdated, entity: AuditEntity.Organization, entityId: organization._id, details: { ...body } },
        session
      );
      return result;
    });

    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Organisation updated.",
      data: { organization: organizationService.toPublic(updated!) },
    });
  }

  // Q22: whether whoever records a payment may also verify it.
  public async updateSettings(req: CustomRequest, res: Response) {
    const body: IUpdateOrganizationSettingsInput = req.body;
    const organization = req.organization!;
    let salesPhoneE164: string | null | undefined;
    if (body.salesPhone !== undefined) {
      salesPhoneE164 = body.salesPhone ? phoneUtil.toE164(body.salesPhone, organization.country) : null;
      if (body.salesPhone && !salesPhoneE164) throw new AppError(400, "Please enter a valid phone number.");
    }
    // "" clears it.
    const typed = (text?: string) => (text === undefined ? undefined : text || null);
    const changes = { requireDifferentVerifier: body.requireDifferentVerifier, salesPhoneE164, address: typed(body.address), registrationNumber: typed(body.registrationNumber) };
    const updated = await transactionUtil.run(async (session) => {
      const result = await organizationService.updateSettings(organization._id, changes, session);
      await auditEventService.record(
        {
          action: AuditAction.OrganizationSettingsUpdated,
          entity: AuditEntity.Organization,
          entityId: organization._id,
          details: Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
        },
        session
      );
      return result;
    });
    return utils.customResponse({
      status: 200,
      res,
      message: MessageResponse.Success,
      description: "Settings saved.",
      data: { organization: organizationService.toPublic(updated!) },
    });
  }

  public async uploadLogo(req: CustomRequest, res: Response) {
    const updated = await companyLogoService.save(req.organization!._id, req.user!, req.body as Buffer);
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: "Logo saved.", data: { organization: organizationService.toPublic(updated) } });
  }

  public async removeLogo(req: CustomRequest, res: Response) {
    const updated = await companyLogoService.takeOff(req.organization!._id);
    return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "Logo taken off.", data: { organization: organizationService.toPublic(updated) } });
  }

  public async logo(req: CustomRequest, res: Response) {
    const id = req.organization!.settings.logoFileId;
    if (!id) throw new AppError(404, "There is no logo.");
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    return res.status(200).type("image/jpeg").send(await companyLogoService.read(id));
  }
}

export const organizationController = new OrganizationController();
