import { redirect } from "next/navigation";

export default function FollowUpsRedirectPage() {
  redirect("/?tab=follow-ups");
}
