import { ClerkProvider } from "@clerk/nextjs";
import { ClerkBoard } from "./ClerkBoard";

export const dynamic = "force-dynamic";
export default function Page() {
  return (
    <ClerkProvider dynamic>
      <ClerkBoard />
    </ClerkProvider>
  );
}
