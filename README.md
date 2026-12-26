# CairnCI-Extensions — optional add-ons for CairnCI

> **Not affiliated with Salesforce.** CairnCI is an independent,
> community-maintained open-source project. It is **not** affiliated with,
> endorsed by, sponsored by, or supported by Salesforce, Inc. "Salesforce",
> "Salesforce DX", and "SFDX" are trademarks of Salesforce, Inc., referenced
> here only nominatively to indicate the platform these tools work with.

Optional, opt-in extensions for [CairnCI](https://github.com/Fossiltalk/CairnCI-Public).
The core validate/deploy reusable workflows and the extension caller live in
the main CairnCI repo; this repo holds standalone actions you add only when
you want them. Each extension versions independently and is developed and
tested in [CairnCI-Internal](https://github.com/Fossiltalk/CairnCI-Internal)
before being published here — see that repo's
[docs/extensions.md](https://github.com/Fossiltalk/CairnCI-Internal/blob/main/docs/extensions.md)
for the development and release process.

## Extensions

### permset-access-gate

**Org-free.** Inspects the current PR's git diff for newly created custom
fields and objects and verifies that the permission sets committed in the
repo grant a configured minimum access level to each — encoding the
Salesforce deploy-time rules around required/master-detail fields, read-only
formula/auto-number/roll-up fields, and master-detail child object
dependencies, so it never asks for a grant Salesforce would reject.

- Action: [`.github/actions/permset-access-gate`](.github/actions/permset-access-gate)
- Docs: [`.github/actions/permset-access-gate/README.md`](.github/actions/permset-access-gate/README.md)

```yaml
- uses: Fossiltalk/CairnCI-Extensions/.github/actions/permset-access-gate@permset-access-gate/v1
  with:
    source-dir: force-app
```

### omnistudio-standard-runtime-cache-refresh

**Warn-only, never fails the job.** For OmniStudio **Standard Runtime** orgs
(not the `vlocity_cmt` managed package). The Metadata API deploys OmniScript /
Integration Procedure / FlexCard definitions but doesn't trigger the
compile/activation side effects the Designer's Activate button performs, so
deployed components can silently stay stale. This action reads the deploy's
own delta manifest, checks active/version state via SOQL, and reactivates
only what's out of sync by driving the org's compile pages with a headless
browser, reusing the deploy job's existing `sf` session.

- Action: [`.github/actions/omnistudio-standard-runtime-cache-refresh`](.github/actions/omnistudio-standard-runtime-cache-refresh)
- Docs: [`.github/actions/omnistudio-standard-runtime-cache-refresh/README.md`](.github/actions/omnistudio-standard-runtime-cache-refresh/README.md)

```yaml
- uses: Fossiltalk/CairnCI-Extensions/.github/actions/omnistudio-standard-runtime-cache-refresh@omnistudio-standard-runtime-cache-refresh/v1
```

Pair it with CairnCI core's `omnistudioStandardRuntimeFirst` deploy setting —
this extension only checks and refreshes; it never deploys anything itself.

### field-governance-gate

**Org-free.** Fails a PR when a custom field it **adds or modifies** is missing
the governance metadata your policy requires — Description, Help Text, Data
Owner, Field Usage, Data Sensitivity Level, Compliance Categorization. Because
it only audits what the PR touched, a repo can adopt a standard without
backfilling existing fields first.

Policy is source-tracked in the consumer repo and layered: repository-level
defaults, then per object family (`__c` / `__mdt` / `__e` / `__b` / standard),
then scoped rules, then per object, then per tag. Requirements go beyond mere
presence — `minLength` catches `description: "TBD"`, `allowed` pins a value set
that Salesforce itself does not validate. Severity is `error` (blocks) or
`warn` (annotates, never blocks) and is settable right down to the individual
tag. The gate is opt-in: with no config file it does nothing.

- Action: [`.github/actions/field-governance-gate`](.github/actions/field-governance-gate)
- Docs: [`.github/actions/field-governance-gate/README.md`](.github/actions/field-governance-gate/README.md)
- Example caller: [examples/caller-field-gate.yml](examples/caller-field-gate.yml)
- Example policy file: [examples/field-governance-gate.json](examples/field-governance-gate.json)

```yaml
- uses: Fossiltalk/CairnCI-Extensions/.github/actions/field-governance-gate@field-governance-gate/v1
  with:
    source-dir: force-app
```

> Renamed from `field-permset-gate`, which was never tagged here and has been
> removed. Its permission-set *access* checks live in `permset-access-gate`
> above; a migration table is in the action's README.

## Versioning and tagging

Tags are scoped per extension, `<extension-name>/vX.Y.Z`, with a floating
major alias `<extension-name>/v1` that consumers pin to for automatic
patch/minor updates:

```yaml
uses: Fossiltalk/CairnCI-Extensions/.github/actions/<extension-name>@<extension-name>/v1
```

Or lock to an exact version for full reproducibility:

```yaml
uses: Fossiltalk/CairnCI-Extensions/.github/actions/<extension-name>@<extension-name>/v1.0.0
```

Extensions version and release independently of each other and of CairnCI
core.

## Development

Each extension's own README documents how to run its tests — dependency-free
extensions (`permset-access-gate`, `field-governance-gate`) use Node's built-in
test runner with no install step; `omnistudio-standard-runtime-cache-refresh`
carries its own `package.json` (bundled at publish time with `@vercel/ncc`
into a checked-in `dist/`) and needs `npm install` inside its own directory.

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs `actionlint`
(YAML + embedded-bash shellcheck), `yamllint`, and `npm run test:gate` on
every PR.

## License

Licensed under the [Apache License 2.0](LICENSE).
