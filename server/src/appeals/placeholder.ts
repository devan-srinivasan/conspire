import type { AppealReviewer } from "./types.js";

/** PLACEHOLDER: every appeal is approved and its string removed. Replace with AI triage that escalates to a human. */
export const approveAllAppeals: AppealReviewer = {
  name: "placeholder-approve-all",
  async review() {
    return { decision: "uphold", rationale: "Placeholder reviewer: automatic approval, no one has checked this appeal yet." };
  },
};
