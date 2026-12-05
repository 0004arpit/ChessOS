import { ErrorState } from "@/components/ui/ErrorState";

export default function GameNotFound() {
  return (
    <ErrorState
      testId="game-not-found"
      title="Game not found"
      body="This game doesn't exist in your account. It may have been deleted, or the link belongs to another account."
      links={[
        { href: "/games", label: "All games" },
        { href: "/dashboard", label: "Dashboard" },
      ]}
    />
  );
}
