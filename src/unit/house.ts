import Joi from "joi";
import { Schema } from "mongoose";
import { FinishingLevel, HouseType, UnitType } from "./enum";

/**
 * House details (11 December, spec §8 Unit): bedrooms, bathrooms, house type,
 * the floor of an apartment, the finishing level and, for an off-plan unit,
 * the expected completion date. Kept on a unit (the units list, the sale
 * form, exports) and on a price line of the property information, which is
 * what buyers and the AI see once approved. Plots have none.
 */
export interface IHouseDetails {
  bedrooms?: number;
  bathrooms?: number;
  houseType?: HouseType;
  floor?: number;
  finishing?: FinishingLevel;
  offPlan?: boolean;
  // YYYY-MM-DD, only when off-plan.
  expectedCompletion?: string;
}

export const HOUSE_LIMITS = { rooms: 20, lowestFloor: -3, highestFloor: 200 } as const;

const HOUSE_TYPES_WITH_DETAILS = [UnitType.House, UnitType.Apartment, UnitType.Other];

export const houseSchema = new Schema<IHouseDetails>(
  {
    bedrooms: { type: Number, min: 0, max: HOUSE_LIMITS.rooms },
    bathrooms: { type: Number, min: 0, max: HOUSE_LIMITS.rooms },
    houseType: { type: String, enum: Object.values(HouseType) },
    floor: { type: Number, min: HOUSE_LIMITS.lowestFloor, max: HOUSE_LIMITS.highestFloor },
    finishing: { type: String, enum: Object.values(FinishingLevel) },
    offPlan: { type: Boolean },
    expectedCompletion: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  },
  { _id: false }
);

const rooms = (what: string) =>
  Joi.number()
    .integer()
    .min(0)
    .max(HOUSE_LIMITS.rooms)
    .messages({ "number.base": `${what} must be a number.`, "number.integer": `${what} must be a whole number.`, "number.min": `${what} can't be negative.`, "number.max": `${what} can be at most ${HOUSE_LIMITS.rooms}.` });

/**
 * The house details of a unit or price line whose type is in `typeKey`
 * (`type` on a unit, `unitType` on a price line). Refused on plots; the floor
 * only on apartments, the house type not on apartments; a completion date
 * only for off-plan units, and required for them.
 */
export const houseValidator = (typeKey: string) =>
  Joi.object<IHouseDetails>({
    bedrooms: rooms("Bedrooms"),
    bathrooms: rooms("Bathrooms"),
    houseType: Joi.string()
      .valid(...Object.values(HouseType))
      .when(Joi.ref(`...${typeKey}`), { is: UnitType.Apartment, then: Joi.forbidden() })
      .messages({ "any.only": "Please choose a house type from the list.", "any.unknown": "An apartment has a floor, not a house type." }),
    floor: Joi.number()
      .integer()
      .min(HOUSE_LIMITS.lowestFloor)
      .max(HOUSE_LIMITS.highestFloor)
      .when(Joi.ref(`...${typeKey}`), { not: UnitType.Apartment, then: Joi.forbidden() })
      .messages({ "number.base": "Floor must be a number.", "number.integer": "Floor must be a whole number.", "any.unknown": "Only an apartment has a floor." }),
    finishing: Joi.string()
      .valid(...Object.values(FinishingLevel))
      .messages({ "any.only": "Please choose carcass, semi-finished or fully finished." }),
    offPlan: Joi.boolean(),
    expectedCompletion: Joi.string()
      .pattern(/^\d{4}-\d{2}-\d{2}$/)
      .when("offPlan", { is: true, then: Joi.required(), otherwise: Joi.forbidden() })
      .messages({
        "string.pattern.base": "The expected completion date must be a date.",
        "any.required": "An off-plan unit needs its expected completion date.",
        "any.unknown": "Only an off-plan unit has an expected completion date.",
      }),
  })
    .when(Joi.ref(`..${typeKey}`), { not: Joi.valid(...HOUSE_TYPES_WITH_DETAILS), then: Joi.forbidden() })
    .messages({ "any.unknown": "House details are for houses and apartments, not plots." });

// The stored details as the API returns them, leaving out what wasn't given.
export const publicHouse = (house?: IHouseDetails | null): IHouseDetails | undefined => {
  if (!house) return undefined;
  const details: IHouseDetails = {
    ...(house.bedrooms !== undefined && house.bedrooms !== null && { bedrooms: house.bedrooms }),
    ...(house.bathrooms !== undefined && house.bathrooms !== null && { bathrooms: house.bathrooms }),
    ...(house.houseType && { houseType: house.houseType }),
    ...(house.floor !== undefined && house.floor !== null && { floor: house.floor }),
    ...(house.finishing && { finishing: house.finishing }),
    ...(house.offPlan && { offPlan: true, expectedCompletion: house.expectedCompletion }),
  };
  return Object.keys(details).length ? details : undefined;
};

const HOUSE_TYPE_TEXT: Record<HouseType, string> = {
  [HouseType.Terrace]: "terrace",
  [HouseType.SemiDetached]: "semi-detached",
  [HouseType.Detached]: "detached",
  [HouseType.Duplex]: "duplex",
  [HouseType.Bungalow]: "bungalow",
  [HouseType.Other]: "other house type",
};
const FINISHING_TEXT: Record<FinishingLevel, string> = {
  [FinishingLevel.Carcass]: "carcass",
  [FinishingLevel.SemiFinished]: "semi-finished",
  [FinishingLevel.FullyFinished]: "fully finished",
};

// One line for exports: "3 bed · 3 bath · terrace · fully finished · off-plan, completion 2027-06-30".
export const houseLine = (house?: IHouseDetails | null) => {
  const details = publicHouse(house);
  if (!details) return "";
  return [
    details.bedrooms !== undefined && `${details.bedrooms} bed`,
    details.bathrooms !== undefined && `${details.bathrooms} bath`,
    details.houseType && HOUSE_TYPE_TEXT[details.houseType],
    details.floor !== undefined && (details.floor === 0 ? "ground floor" : `floor ${details.floor}`),
    details.finishing && FINISHING_TEXT[details.finishing],
    details.offPlan && `off-plan, completion ${details.expectedCompletion}`,
  ]
    .filter(Boolean)
    .join(" · ");
};
