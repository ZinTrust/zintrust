# ZinTrust VS Code Extensions Release

## Local Release Prep

Run the extension workspace release pack locally from the repository root:

```bash
npm --prefix exts ci
npm --prefix exts run release:artifacts
```

This flow will:

- compile every extension workspace,
- run the shared command-surface and focused behavior tests,
- package each workspace with `vsce`, and
- collect the resulting `.vsix` files into `exts/.artifacts/vsix/`.

## Marketplace Metadata

Each extension manifest under `exts/zintrust-*/package.json` is expected to keep:

- `publisher: zintrust`
- repository metadata pointing to `https://github.com/ZinTrust/zintrust.git`
- a package-local homepage and bugs URL
- `README.md`, `LICENSE.md`, and compiled output in the shipped `files` whitelist

The release validation script checks these fields before artifacts are collected.

## GitHub Actions

The repository workflow at `.github/workflows/exts-release.yml` packages the extension workspace on manual dispatch or an `exts-v*` tag push and uploads the `.vsix` files as build artifacts.

For `exts-v*` tag pushes, a second job (`publish_marketplace`) publishes the packaged `.vsix` files to the Visual Studio Code Marketplace:

- **Trusted Publishing (primary).** The job holds `id-token: write`, and when no `VSCE_PAT` secret is configured it publishes via `vsce publish --oidc` against the publisher's Trusted Publishing policy (`exts-release-publish`, GitHub Actions provider, repository `ZinTrust/zintrust`, workflow `exts-release.yml`). No publishing secret is stored in the repository.
- **PAT fallback.** If a `VSCE_PAT` secret is configured, it is used instead (Marketplace > Manage scope).

Both paths run the same publish script (`npm --prefix exts run publish`) and the same validated artifacts.

## One-Time Marketplace Setup

1. **Create the publisher.** Sign in at the [Marketplace publisher management portal](https://marketplace.visualstudio.com/manage) with a Microsoft account and create a publisher with the ID `zintrust` (the ID must match `publisher` in every extension manifest).
2. **Configure Trusted Publishing (CI, no secret).** Under the publisher's **Trusted Publishing** tab, keep the policy `exts-release-publish` pointing at the GitHub Actions workflow `.github/workflows/exts-release.yml` in `ZinTrust/zintrust`. The publish job requests an OIDC token (`id-token: write`) and `vsce publish --oidc` exchanges it for a short-lived session — no secret is stored.
3. **Optional local-publish PAT.** Local publishing from a checkout cannot use OIDC. Create a Personal Access Token on the [Azure DevOps organization backing the publisher](https://dev.azure.com) (**User settings > Personal access tokens**, scope **Marketplace > Manage**) and store it as the `VSCE_PAT` secret if you want the CI fallback, or keep it only in your local environment.

## Publishing a Release

1. **Bump versions.** `vsce` rejects publishing a version that already exists on the Marketplace, so increment the `version` field in each `exts/zintrust-*/package.json` you intend to release (the extension pack version can stay as-is unless its content changed).
2. **Tag and push.** Create an `exts-v*` tag (for example `exts-v1.0.0`) and push it. The workflow packages all extensions, uploads the VSIX artifacts, and publishes them to the Marketplace.
   The publish script checks the Marketplace first and publishes extensions that do not exist yet before retrying already-published versions, so the rolling new-extension creation quota is spent on pending extensions.
3. **Local publish (optional).** Publishing from a checkout requires a `VSCE_PAT` (OIDC only works inside GitHub Actions):

```bash
npm --prefix exts ci
export VSCE_PAT="<your-token>"
npm --prefix exts run release:artifacts
npm --prefix exts run publish
```

## Open VSX (Optional Second Store)

The Open VSX Registry (`open-vsx.org`) serves VSCodium, Cursor, Windsurf, and other non-Microsoft editors. To publish there as well, create an Open VSX publisher and token ([publishing guide](https://github.com/EclipseFdn/open-vsx.org/wiki/Publishing-Extensions)), store it as an `OVSX_PAT` secret, and add a publish step that runs `npx ovsx publish` with `--packagePath` per artifact.
