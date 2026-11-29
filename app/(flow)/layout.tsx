import { ProfileBar } from "@/components/ProfileBar";

/** The list / survey / results pages share the profile switcher. (A route group: URLs do not change.) */
export default function FlowLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ProfileBar />
      {children}
    </>
  );
}
