export const REPO_URL = "https://github.com/marimo-team/marimo-glance";
export const ISSUES_URL = `${REPO_URL}/issues`;
export const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md`;

export function ExternalLink({ href, children }: { href: string; children: string }) {
  return (
    <a className="text-primary hover:underline" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
