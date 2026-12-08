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

For `exts-v*` tag pushes, a second job (`publish_marketplace`) publishes the packaged `.vsix` files to the Visual Studio Code Marketplace. The publish step runs only when the `VSCE_PAT` secret is configured; otherwise it is skipped with a visible notice and the packaged artifacts remain available.

## One-Time Marketplace Setup

1. **Create the publisher.** Sign in at the [Marketplace publisher management portal](https://marketplace.visualstudio.com/manage) with a Microsoft account and create a publisher with the ID `zintrust` (the ID must match `publisher` in every extension manifest).
2. **Create a Personal Access Token.** Go to the [Azure DevOps organization backing that publisher](https://dev.azure.com), open **User settings > Personal access tokens**, and create a token:
   - Organization: **All accessible organizations**
   - Scope: **Marketplace > Manage** (minimum required scope for publishing)
3. **Store the token** as the `VSCE_PAT` secret in the GitHub repository settings (**Settings > Secrets and variables > Actions**).

## Publishing a Release

1. **Bump versions.** `vsce` rejects publishing a version that already exists on the Marketplace, so increment the `version` field in each `exts/zintrust-*/package.json` you intend to release (the extension pack version can stay as-is unless its content changed).
2. **Tag and push.** Create an `exts-v*` tag (for example `exts-v1.0.0`) and push it. The workflow packages all extensions, uploads the VSIX artifacts, and publishes them to the Marketplace.
3. **Local publish (optional).** You can publish from a checkout instead of CI:

```bash
npm --prefix exts ci
export VSCE_PAT="<your-token>"
npm --prefix exts run release:artifacts
npm --prefix exts run publish
```

## Open VSX (Optional Second Store)

The Open VSX Registry (`open-vsx.org`) serves VSCodium, Cursor, Windsurf, and other non-Microsoft editors. To publish there as well, create an Open VSX publisher and token ([publishing guide](https://github.com/EclipseFdn/open-vsx.org/wiki/Publishing-Extensions)), store it as an `OVSX_PAT` secret, and add a publish step that runs `npx ovsx publish` with `--packagePath` per artifact.
