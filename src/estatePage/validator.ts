import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import { commonValidator } from "../utils/validator";
import { SLUG_REGEX } from "../trackedLink/constants";
import { photoSize } from "../estatePhoto/validator";
import { PAGE_LIMITS, PAGE_SLUG_REGEX, SHARE_CODE_REGEX } from "./constants";
import { IPagePhotoParams, IPageSlugParams, IPageStatsQuery, IPageVisitInput, IShareInput } from "./interface";
import { IEstatePageInput } from "../estate/interface";

const slugParams = Joi.object<IPageSlugParams>({ slug: Joi.string().pattern(PAGE_SLUG_REGEX).required() });

// Where a visit came from. Values that aren't well formed, and any other
// keys (utm_…), are dropped rather than refused: the buyer still gets through.
const source = Joi.object<IPageVisitInput>({ l: Joi.string().max(40), s: Joi.string().max(40) })
  .options({ stripUnknown: true })
  .custom((value: IPageVisitInput) => ({
    ...(value.l && SLUG_REGEX.test(value.l) && { l: value.l }),
    ...(value.s && SHARE_CODE_REGEX.test(value.s) && { s: value.s }),
  }));

class EstatePageValidator {
  public page(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: slugParams }, req, res, next);
  }

  public visit(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: slugParams, body: source }, req, res, next);
  }

  public whatsapp(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: slugParams, query: source }, req, res, next);
  }

  public photo(req: Request, res: Response, next: NextFunction) {
    const params = Joi.object<IPagePhotoParams>({
      slug: Joi.string().pattern(PAGE_SLUG_REGEX).required(),
      photoId: commonValidator.id("Photo").required(),
      size: photoSize(),
    });
    return commonValidator.validate({ params }, req, res, next);
  }

  public setPage(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IEstatePageInput>({
      published: Joi.boolean().strict().required().messages({ "any.required": "Say whether the page is published." }),
      searchEngines: Joi.boolean().strict(),
    });
    return commonValidator.validate({ params: commonValidator.idParams("Estate"), body }, req, res, next);
  }

  public share(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IShareInput>({
      estateIds: Joi.array()
        .items(commonValidator.id("Estate"))
        .min(1)
        .max(PAGE_LIMITS.estatesPerShare)
        .unique()
        .required()
        .messages({
          "array.min": "Choose at least one estate to share.",
          "array.max": `Share at most ${PAGE_LIMITS.estatesPerShare} estates at a time.`,
          "array.unique": "Each estate can be shared once.",
          "any.required": "Choose at least one estate to share.",
        }),
    });
    return commonValidator.validate({ body }, req, res, next);
  }

  public stats(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object<IPageStatsQuery>({ days: Joi.number().integer().min(1).max(PAGE_LIMITS.statsMaxDays) });
    return commonValidator.validate({ params: commonValidator.idParams("Estate"), query }, req, res, next);
  }
}

export const estatePageValidator = new EstatePageValidator();
