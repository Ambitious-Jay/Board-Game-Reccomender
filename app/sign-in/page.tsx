import { signInAction } from "@/app/auth/actions";
import { AuthForm } from "@/components/AuthForm";

export default function SignInPage() {
  return <AuthForm mode="sign-in" action={signInAction} />;
}
