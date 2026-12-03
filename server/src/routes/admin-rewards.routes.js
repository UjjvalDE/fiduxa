// Fiduxa Rewards admin API – mounted on the admin router (admin session required)
import express from "express";
import {
  addCustomerNote,
  addReferralNote,
  adjustCustomerPoints,
  approveReferral,
  campaignResults,
  createCampaign,
  exportRewardTransactions,
  getReferral,
  getRewardCustomer,
  listCampaigns,
  listFlags,
  listReferrals,
  listRewardCustomers,
  listRewardsAudit,
  listRewardTransactions,
  markReferralForReview,
  recalculateCustomer,
  recheckReferral,
  rejectReferral,
  releasePendingTransaction,
  reverseTransaction,
  setCampaignStatus,
  setCustomerRewardsStatus,
  updateCampaign,
  updateFlag,
} from "../controllers/admin-rewards.controller.js";
import { exportRewardsReport, getRewardsOverview, getRewardsReport } from "../controllers/admin-rewards-reports.controller.js";

export const adminRewardsRouter = express.Router();

adminRewardsRouter.get("/overview", getRewardsOverview);
adminRewardsRouter.get("/reports", getRewardsReport);
adminRewardsRouter.get("/reports/export.csv", exportRewardsReport);

adminRewardsRouter.get("/customers", listRewardCustomers);
adminRewardsRouter.get("/customers/:id", getRewardCustomer);
adminRewardsRouter.post("/customers/:id/adjust", adjustCustomerPoints);
adminRewardsRouter.post("/customers/:id/suspend", setCustomerRewardsStatus("suspended"));
adminRewardsRouter.post("/customers/:id/restore", setCustomerRewardsStatus("active"));
adminRewardsRouter.post("/customers/:id/notes", addCustomerNote);
adminRewardsRouter.post("/customers/:id/recalculate", recalculateCustomer);

adminRewardsRouter.get("/transactions", listRewardTransactions);
adminRewardsRouter.get("/transactions/export.csv", exportRewardTransactions);
adminRewardsRouter.post("/transactions/:id/release", releasePendingTransaction);
adminRewardsRouter.post("/transactions/:id/reverse", reverseTransaction);

adminRewardsRouter.get("/referrals", listReferrals);
adminRewardsRouter.get("/referrals/:id", getReferral);
adminRewardsRouter.post("/referrals/:id/review", markReferralForReview);
adminRewardsRouter.post("/referrals/:id/approve", approveReferral);
adminRewardsRouter.post("/referrals/:id/reject", rejectReferral);
adminRewardsRouter.post("/referrals/:id/recheck", recheckReferral);
adminRewardsRouter.post("/referrals/:id/notes", addReferralNote);

adminRewardsRouter.get("/campaigns", listCampaigns);
adminRewardsRouter.post("/campaigns", createCampaign);
adminRewardsRouter.patch("/campaigns/:id", updateCampaign);
adminRewardsRouter.post("/campaigns/:id/status", setCampaignStatus);
adminRewardsRouter.get("/campaigns/:id/results", campaignResults);

adminRewardsRouter.get("/flags", listFlags);
adminRewardsRouter.patch("/flags/:id", updateFlag);

adminRewardsRouter.get("/audit", listRewardsAudit);
