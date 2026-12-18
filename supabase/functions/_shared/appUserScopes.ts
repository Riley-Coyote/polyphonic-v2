// Scopes each linked account asks for. Sent at consent and required on every call.
// GitHub: profile only — public repositories are listed without the "repo" scope.
export const GITHUB_SCOPES = ["read:user"];
// X: read the profile, post on the person's behalf, and renew access.
export const X_SCOPES = ["users.read", "tweet.read", "tweet.write", "offline.access"];
