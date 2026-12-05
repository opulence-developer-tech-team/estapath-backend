import { BuyerSource, BuyerStage, LostReason } from "../buyer/enum";
import { CampaignPlatform, LeadCaptureMethod } from "../campaign/enum";
import { InspectionStatus, InspectionType, InterestLevel } from "../inspection/enum";
import { SeedAssignee } from "./enum";
import { ISeedBuyer, ISeedCampaign } from "./interface";

// Demo Estates Ltd's campaigns (Phase 3), each with one tracked link.
export const SEED_CAMPAIGNS: ISeedCampaign[] = [
  {
    name: "TikTok December",
    platform: CampaignPlatform.TikTok,
    refCode: "TK-01",
    prefilledMessage: "Hi, I saw your TikTok about Palm Grove",
    estateName: "Palm Grove Estate",
    leadCaptureMethod: LeadCaptureMethod.TrackedLink,
    linkLabel: "TikTok bio link",
  },
  {
    name: "Instagram Lekki reels",
    platform: CampaignPlatform.Instagram,
    refCode: "IG-01",
    estateName: "Palm Grove Estate",
    leadCaptureMethod: LeadCaptureMethod.TrackedLink,
    linkLabel: "Reel caption link",
  },
  {
    name: "Cedar Court flyers",
    platform: CampaignPlatform.Facebook,
    refCode: "FB-01",
    prefilledMessage: "Hello, I'd like to know more about Cedar Court",
    estateName: "Cedar Court",
    leadCaptureMethod: LeadCaptureMethod.QrCode,
    linkLabel: "Flyer QR code",
  },
];

const { Rep1, Rep2 } = SeedAssignee;

// 20 buyers across the stages a person can set (spec §11; the sale stages
// come with sales in Phase 4): two reps' and some unassigned, some from
// campaigns, some overdue, with notes, calls and inspections.
export const SEED_BUYERS: ISeedBuyer[] = [
  // Enquiry (4)
  { name: "Amaka Nwosu", phone: "0806 410 0001", source: BuyerSource.TikTok, stage: BuyerStage.Enquiry, refCode: "TK-01", enquiredDaysAgo: 0, nextAction: "First call", nextActionInDays: 0 },
  { name: "Chukwuemeka Obi", phone: "0806 410 0002", source: BuyerSource.Instagram, stage: BuyerStage.Enquiry, refCode: "IG-01", enquiredDaysAgo: 1, assignee: Rep1, nextAction: "Call back after 5pm", nextActionInDays: 0 },
  { name: "Folake Adeyemi", phone: "0806 410 0003", source: BuyerSource.Referral, stage: BuyerStage.Enquiry, enquiredDaysAgo: 2, assignee: Rep2, note: "Referred by Mrs Coker (bought A-3)." },
  { name: "Ibrahim Sani", phone: "0806 410 0004", source: BuyerSource.WhatsApp, stage: BuyerStage.Enquiry, enquiredDaysAgo: 3, nextAction: "Send the price list", nextActionInDays: -1 },
  // Contacted (3)
  { name: "Kemi Oladipo", phone: "0806 410 0005", source: BuyerSource.TikTok, stage: BuyerStage.Contacted, refCode: "TK-01", enquiredDaysAgo: 4, assignee: Rep1, answeredCallDaysAgo: 3, nextAction: "Ask about budget", nextActionInDays: 1 },
  { name: "Bisi Akande", phone: "0806 410 0006", source: BuyerSource.Facebook, stage: BuyerStage.Contacted, refCode: "FB-01", enquiredDaysAgo: 6, assignee: Rep2, answeredCallDaysAgo: 5, nextAction: "Send Cedar Court brochure", nextActionInDays: -2 },
  { name: "Tolu Ogunleye", phone: "0806 410 0007", source: BuyerSource.PhoneCall, stage: BuyerStage.Contacted, enquiredDaysAgo: 5, answeredCallDaysAgo: 5 },
  // Qualified (3)
  { name: "Zainab Bello", phone: "0806 410 0008", source: BuyerSource.Instagram, stage: BuyerStage.Qualified, refCode: "IG-01", enquiredDaysAgo: 9, assignee: Rep1, city: "Lagos", budgetNaira: [12_000_000, 16_000_000], interestNotes: "500 sqm, dry land, near the gate", nextAction: "Offer a Saturday inspection", nextActionInDays: 1 },
  { name: "Oluwaseun Ajayi", phone: "0806 410 0009", source: BuyerSource.Realtor, stage: BuyerStage.Qualified, enquiredDaysAgo: 12, assignee: Rep2, city: "Ibadan", budgetNaira: [80_000_000, 95_000_000], interestNotes: "4-bedroom terrace in Abuja for his parents" },
  { name: "Ngozi Umeh", phone: "0806 410 0010", source: BuyerSource.WalkIn, stage: BuyerStage.Qualified, enquiredDaysAgo: 8, assignee: Rep1, note: "Visited the office; wants the 12-month plan.", nextAction: "Confirm which plan she prefers", nextActionInDays: -3 },
  // Inspection scheduled (3)
  {
    name: "Yusuf Abdullahi", phone: "0806 410 0011", source: BuyerSource.TikTok, stage: BuyerStage.InspectionScheduled, refCode: "TK-01", enquiredDaysAgo: 10, assignee: Rep1, answeredCallDaysAgo: 2,
    inspection: { estateName: "Palm Grove Estate", unitLabel: "A-4", type: InspectionType.Physical, inDays: 1, status: InspectionStatus.Scheduled },
  },
  {
    name: "Funmi Coker", phone: "0806 410 0012", source: BuyerSource.Referral, stage: BuyerStage.InspectionScheduled, enquiredDaysAgo: 14, assignee: Rep2,
    inspection: { estateName: "Palm Grove Estate", type: InspectionType.Physical, inDays: 3, status: InspectionStatus.Scheduled },
  },
  {
    name: "Chinedu Okeke", phone: "0806 410 0013", source: BuyerSource.Facebook, stage: BuyerStage.InspectionScheduled, refCode: "FB-01", enquiredDaysAgo: 11, assignee: Rep2, city: "London", abroadIn: "GB",
    interestNotes: "Lives in the UK; video tour first",
    inspection: { estateName: "Cedar Court", unitLabel: "T-2", type: InspectionType.Video, inDays: 0, status: InspectionStatus.Scheduled },
  },
  // Inspection completed (2)
  {
    name: "Halima Musa", phone: "0806 410 0014", source: BuyerSource.Instagram, stage: BuyerStage.InspectionCompleted, refCode: "IG-01", enquiredDaysAgo: 20, assignee: Rep1, nextAction: "Send the 12-month plan breakdown", nextActionInDays: 2,
    inspection: { estateName: "Palm Grove Estate", unitLabel: "B-2", type: InspectionType.Physical, inDays: -4, status: InspectionStatus.Completed, interestLevel: InterestLevel.High, objections: ["Road access in the rainy season"], outcomeNotes: "Liked the corner plot B-2." },
  },
  {
    name: "Segun Afolabi", phone: "0806 410 0015", source: BuyerSource.Sms, stage: BuyerStage.InspectionCompleted, enquiredDaysAgo: 18, assignee: Rep2, nextAction: "Follow up on his decision", nextActionInDays: -1,
    inspection: { estateName: "Cedar Court", type: InspectionType.Physical, inDays: -6, status: InspectionStatus.Completed, interestLevel: InterestLevel.Medium, objections: ["Price", "Power supply"] },
  },
  // Negotiation (3)
  {
    name: "Ifeoma Nnaji", phone: "0806 410 0016", source: BuyerSource.TikTok, stage: BuyerStage.Negotiation, refCode: "TK-01", enquiredDaysAgo: 25, assignee: Rep1, answeredCallDaysAgo: 1, budgetNaira: [15_000_000, 15_000_000], nextAction: "Confirm the outright discount", nextActionInDays: 0,
    inspection: { estateName: "Palm Grove Estate", unitLabel: "A-1", type: InspectionType.Physical, inDays: -10, status: InspectionStatus.Completed, interestLevel: InterestLevel.High, outcomeNotes: "Ready to pay outright if OUTRIGHT5 applies." },
  },
  { name: "Damilola Fashola", phone: "0806 410 0017", source: BuyerSource.Referral, stage: BuyerStage.Negotiation, enquiredDaysAgo: 30, assignee: Rep2, note: "Asked for 30 months instead of 24.", nextAction: "Ask the owner about 30 months", nextActionInDays: 1 },
  { name: "Uche Madu", phone: "0806 410 0018", source: BuyerSource.WhatsApp, stage: BuyerStage.Negotiation, enquiredDaysAgo: 22, assignee: Rep1, answeredCallDaysAgo: 4, nextAction: "Send the offer letter draft", nextActionInDays: -2 },
  // Lost (2)
  { name: "Aisha Lawal", phone: "0806 410 0019", source: BuyerSource.Facebook, stage: BuyerStage.Lost, enquiredDaysAgo: 40, assignee: Rep2, lostReason: LostReason.Price },
  {
    name: "Tunji Bakare", phone: "0806 410 0020", source: BuyerSource.Instagram, stage: BuyerStage.Lost, enquiredDaysAgo: 35, assignee: Rep1, lostReason: LostReason.WentElsewhere,
    inspection: { estateName: "Palm Grove Estate", type: InspectionType.Physical, inDays: -15, status: InspectionStatus.NoShow },
  },
];
