# Standalone release setup

Publication starts disabled behind repository variable `NPM_TRUSTED_PUBLISHING_ENABLED=true`. The migration does not publish packages or images, deploy services, configure credentials, or create release tags.

Configure npm trusted publishing for splitintech, this repository and its publish workflow before enabling it. Keep existing package names and tag prefixes. Do not republish an existing version to change repository metadata. Run the complete standalone checks and packed-consumer verification before assigning a release version and tag.

Historical source copies are not release authorities. Product releases originate here after repository-specific configuration. See README for operational limits.

## Synthetic source installation

Use the reviewed source revision from this repository. Run `npm ci`, `npm run build`
and `npm pack`, then install the emitted
`splitin-jpmc-zelle-quick-pay-0.1.0-beta.4.tgz` in a separate Node.js 22+ application.
The artifact contains server and React exports, styles, migrations and the synthetic example.
Use `TEST_DATABASE_URL` with `npm run check:packed` to verify an installed consumer and
its loopback reference service, including a fresh PostgreSQL namespace and process recovery.
This release route requires source access and local packaging. npm publication and a
controlled institution pilot remain separate approvals.
