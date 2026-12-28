import type { Status } from "./board";

// The only sentences automation may put in front of a neighbor. The exporter
// writes them into the n8n graph and Convex refuses anything else, so somebody
// who takes over n8n still cannot write to the people on the board.
export const messages: Record<Status, string> = {
  requested: "Someone would like to borrow your tool.",
  approved: "Your request was approved.",
  declined: "Your request was declined.",
  withdrawn: "The borrower withdrew their request.",
  cancelled: "An approved loan was cancelled.",
  expired: "Nobody answered in time, so your request has closed.",
  returned: "The lender recorded your return.",
};
export const reminder = "Your loan is overdue. Please return the tool.";
