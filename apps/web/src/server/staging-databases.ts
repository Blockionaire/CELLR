import approved from "../../../../scripts/catalog-tools/approved-targets.json" with { type: "json" };

/**
 * The hosted databases a deployment that is not production may be given: the staging projects the owner approved,
 * read from the one reviewed list the catalogue tools already use (scripts/catalog-tools/approved-targets.json; a
 * test there makes production impossible on it). A Supabase project's API address is https://<ref>.supabase.co.
 *
 * Preview isolation (lib/database-isolation.ts) allows a build that is not production only on such a host or on the
 * local stack, and shows the "Staging" pill only on such a host. Approving another staging project is a reviewed
 * change to that file, never a variable.
 *
 * Server and build only (next.config.ts, server/env.ts): the name of the staging project has no business in the
 * pages production sends to browsers, and the lint rules keep client code away from server/.
 */
const PROJECT_REF = /^[a-z0-9]+$/;

export const APPROVED_STAGING_DATABASE_HOSTS: readonly string[] = Object.freeze(
  approved.staging_project_refs
    .filter((ref) => PROJECT_REF.test(ref))
    .map((ref) => `${ref}.supabase.co`),
);
