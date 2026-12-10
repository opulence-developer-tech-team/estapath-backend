import { Response } from "express";
import { CustomRequest } from "../utils/interface";
import { MessageResponse, RequestSource } from "../utils/enum";
import { AppError } from "../utils/error";
import { utils } from "../utils";
import { auditEventService } from "../auditEvent/service";
import { AuditAction, AuditEntity } from "../auditEvent/enum";
import { estateService } from "../estate/service";
import { EstateStatus } from "../estate/enum";
import { Role } from "../user/enum";
import { estatePhotoService } from "./service";
import { PHOTO_LIMITS } from "./constants";
import { IPhotoParams, IUploadPhotoQuery } from "./interface";

class EstatePhotoController {
  // Owner/Admin. The same photo uploaded twice to an estate is the photo
  // already there (200, not a second copy).
  public async upload(req: CustomRequest, res: Response) {
    const { estateId } = utils.input<IUploadPhotoQuery>(res, RequestSource.Query);
    const estate = await estateService.findById(estateId);
    if (!estate) throw new AppError(404, "Estate not found.");
    if (estate.status === EstateStatus.Archived) throw new AppError(409, "This estate is archived. Restore it to add photos.");

    const made = await estatePhotoService.makeVariants(req.body as Buffer);
    const same = await estatePhotoService.findSame(estate._id, made.sha256);
    if (same) {
      return utils.customResponse({ status: 200, res, message: MessageResponse.Success, description: "This photo is already uploaded.", data: { photo: estatePhotoService.toPublic(same), duplicate: true } });
    }
    if ((await estatePhotoService.countForEstate(estate._id)) >= PHOTO_LIMITS.uploadsPerEstate) {
      throw new AppError(409, `An estate can have at most ${PHOTO_LIMITS.uploadsPerEstate} uploaded photos.`);
    }
    const photo = await estatePhotoService.save(estate._id, req.userId!, made);
    await auditEventService.record({
      action: AuditAction.EstatePhotoUploaded,
      entity: AuditEntity.Estate,
      entityId: estate._id,
      details: { estateName: estate.name, photoId: String(photo._id), width: photo.width, height: photo.height },
    });
    return utils.customResponse({ status: 201, res, message: MessageResponse.Success, description: "Photo uploaded.", data: { photo: estatePhotoService.toPublic(photo), duplicate: false } });
  }

  // Signed-in users of the organisation (reps: approved photos only).
  public async read(req: CustomRequest, res: Response) {
    const { id, size } = utils.input<IPhotoParams>(res, RequestSource.Params);
    const photo = await estatePhotoService.readable(id, req.user!.role === Role.OwnerAdmin);
    const { variant, bytes } = await estatePhotoService.bytesOf(photo, size);
    res.setHeader("Cache-Control", "private, max-age=600");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    return res.status(200).type(variant.mimeType).send(bytes);
  }
}

export const estatePhotoController = new EstatePhotoController();
