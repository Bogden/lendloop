import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Review } from "./Review";

export default async function Page() {
  const host = (await headers()).get("host");
  if (
    process.env.NODE_ENV !== "development" ||
    host !== "127.0.0.1:3000" ||
    !process.env.REVIEW_TOKENS
  )
    notFound();
  return <Review tokens={JSON.parse(process.env.REVIEW_TOKENS)} />;
}
