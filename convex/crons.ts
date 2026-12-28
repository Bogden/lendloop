import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const crons = cronJobs();
crons.interval(
  "Recover interrupted notifications",
  { minutes: 1 },
  internal.delivery.rescue,
  {},
);
crons.interval(
  "Close requests nobody answered",
  { hours: 1 },
  internal.loans.expire,
  {},
);
export default crons;
