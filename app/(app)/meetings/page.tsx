import { redirect } from "next/navigation";

export default function MeetingsRedirectPage() {
  redirect("/leads?view=meetings");
}
