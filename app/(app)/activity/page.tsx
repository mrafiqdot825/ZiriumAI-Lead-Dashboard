import { redirect } from "next/navigation";

export default function ActivityRedirectPage() {
  redirect("/insights?tab=activity");
}
