import Joi from "joi";
import { Request, Response, NextFunction } from "express";
import config from "../config";
import { commonValidator } from "../utils/validator";
import { utils } from "../utils";
import { MessageResponse } from "../utils/enum";
import { oneTerms, terms } from "../sale/validator";
import { BulkRowAction, DateOrder, ImportConfidence, ImportField, ImportIssue, ImportRowDecision, ImportSourceKind } from "./enum";
import { IAddPageQuery, IBulkRowsInput, IEditRowInput, IPlanChoiceInput, ISaveMappingInput, IUndoInput, IUploadImportQuery } from "./interface";

const params = commonValidator.idParams("Import");
const rowParams = Joi.object({ id: commonValidator.id("Import").required(), rowId: commonValidator.id("Row").required() });
const fileName = Joi.string().trim().max(200).allow("");
const enumOf = <T extends Record<string, string>>(values: T, message: string) =>
  Joi.string()
    .valid(...Object.values(values))
    .messages({ "any.only": message });

// The body is the file's bytes (express.raw on the route), not JSON.
const withBytes = (schemas: Parameters<typeof commonValidator.validate>[0], empty: string) => (req: Request, res: Response, next: NextFunction) => {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return utils.customResponse({ status: 400, res, message: MessageResponse.Error, description: empty, data: null });
  }
  const bytes: Buffer = req.body;
  req.body = {};
  return commonValidator.validate(schemas, req, res, () => {
    req.body = bytes;
    next();
  });
};

class ImportBatchValidator {
  public upload = withBytes(
    {
      query: Joi.object<IUploadImportQuery>({
        estateId: commonValidator.id("Estate").required(),
        kind: enumOf(ImportSourceKind, "Choose a spreadsheet or photos.").required(),
        name: fileName,
        sheet: Joi.string().trim().max(200),
      }),
    },
    "Choose a file to upload."
  );

  public addPage = withBytes({ params, query: Joi.object<IAddPageQuery>({ name: fileName }) }, "Choose a photo to upload.");

  public list(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ query: Joi.object({}) }, req, res, next);
  }

  public id(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params }, req, res, next);
  }

  public rows(req: Request, res: Response, next: NextFunction) {
    const query = Joi.object({
      confidence: enumOf(ImportConfidence, "Unknown confidence."),
      offset: Joi.number().integer().min(0).max(config.import.maxRows).default(0),
      limit: Joi.number().integer().min(1).max(200).default(50),
    });
    return commonValidator.validate({ params, query }, req, res, next);
  }

  public page(req: Request, res: Response, next: NextFunction) {
    const pageParams = Joi.object({ id: commonValidator.id("Import").required(), page: Joi.number().integer().min(1).max(config.import.maxPhotos).required() });
    return commonValidator.validate({ params: pageParams }, req, res, next);
  }

  public row(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params: rowParams }, req, res, next);
  }

  public read(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object({ acceptCost: Joi.boolean().default(false) }) }, req, res, next);
  }

  public sheet(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object({ sheet: Joi.string().trim().min(1).max(200).required().messages({ "any.required": "Choose a sheet." }) }) }, req, res, next);
  }

  public mapping(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<ISaveMappingInput>({
      blocks: Joi.array()
        .items(
          Joi.object({
            block: Joi.number().integer().min(1).max(20).required(),
            columns: Joi.array()
              .items(Joi.object({ column: Joi.string().pattern(/^[A-Z]{1,2}$/).required(), field: enumOf(ImportField, "Choose what each column holds.").required() }))
              .max(config.import.maxColumns)
              .unique("column")
              .required(),
          })
        )
        .min(1)
        .max(20)
        .unique("block")
        .required(),
      dateOrder: enumOf(DateOrder, "Choose how dates are written.").required(),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }

  public plan(req: Request, res: Response, next: NextFunction) {
    const body = oneTerms(
      Joi.object<IPlanChoiceInput>({
        name: Joi.string().trim().allow("").max(80).required(),
        paymentPlanId: commonValidator.id("Payment plan"),
        terms,
      })
    );
    return commonValidator.validate({ params, body }, req, res, next);
  }

  public editRow(req: Request, res: Response, next: NextFunction) {
    const values = Joi.object(Object.fromEntries(Object.values(ImportField).filter((field) => field !== ImportField.Ignore).map((field) => [field, Joi.string().trim().allow("").max(200)])));
    const body = Joi.object<IEditRowInput>({
      values,
      decision: enumOf(ImportRowDecision, "Import or skip the row."),
      verified: Joi.boolean(),
    })
      .or("values", "decision", "verified")
      .messages({ "object.missing": "Nothing to change." });
    return commonValidator.validate({ params: rowParams, body }, req, res, next);
  }

  public bulk(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IBulkRowsInput>({
      action: enumOf(BulkRowAction, "Unknown action.").required(),
      issue: Joi.when("action", { is: BulkRowAction.SkipIssue, then: enumOf(ImportIssue, "Unknown issue.").required(), otherwise: Joi.forbidden() }),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }

  public confirm(req: Request, res: Response, next: NextFunction) {
    return commonValidator.validate({ params, body: Joi.object({ revision: Joi.number().integer().min(0).required() }) }, req, res, next);
  }

  public undo(req: Request, res: Response, next: NextFunction) {
    const body = Joi.object<IUndoInput>({
      reason: Joi.string().trim().min(3).max(200).required().messages({ "any.required": "Please say why the import is being undone.", "string.empty": "Please say why the import is being undone.", "string.min": "Please say why the import is being undone." }),
    });
    return commonValidator.validate({ params, body }, req, res, next);
  }
}

export const importBatchValidator = new ImportBatchValidator();
