import { redirect } from "next/navigation";

export default function ReviewRedirectPage() {
  redirect("/leads?view=review");
}
