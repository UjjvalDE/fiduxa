import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { enterReferralCode, getMyReferrals, getMyRewards, getMyRewardsSummary, getMyTransactions, getProgram, postReferralVisit } from "../controllers/rewards.controller.js";

const router = express.Router();

// Public
router.get("/program", getProgram);
router.post("/ref/visit", postReferralVisit);

// Customer – own data only
router.get("/me", protect, authorize("consumer"), getMyRewards);
router.get("/me/summary", protect, authorize("consumer"), getMyRewardsSummary);
router.get("/me/transactions", protect, authorize("consumer"), getMyTransactions);
router.get("/me/referrals", protect, authorize("consumer"), getMyReferrals);
router.post("/me/referral-code", protect, authorize("consumer"), enterReferralCode);

export default router;
