# CairnCI-Extensions — optional add-ons for CairnCI

> **Not affiliated with Salesforce.** CairnCI is an independent,
> community-maintained open-source project. It is **not** affiliated with,
> endorsed by, sponsored by, or supported by Salesforce, Inc. "Salesforce",
> "Salesforce DX", and "SFDX" are trademarks of Salesforce, Inc., referenced
> here only nominatively to indicate the platform these tools work with.

Optional, opt-in extensions for [CairnCI](https://github.com/Fossiltalk/CairnCI).
The core validate/deploy reusable workflows live in the main CairnCI repo; this
repo holds standalone actions you add only when you want them.

## Extensions

### Field permission-set governance gate

Fails a PR when newly added custom fields lack permission-set access or required
governance metadata, and (optionally) blocks breaking changes to existing fields.

- Action: [`.github/actions/field-permset-gate`](.github/actions/field-permset-gate)
- Docs: [docs/field-governance.md](docs/field-governance.md)
- Example caller: [examples/caller-field-gate.yml](examples/caller-field-gate.yml)
- Example policy file: [examples/field-policy.json](examples/field-policy.json)

Reference it from a PR workflow:

```yaml
- uses: Fossiltalk/CairnCI-Extensions/.github/actions/field-permset-gate@v1
  with:
    source-dir: force-app
    require-permission-set: "true"
```

> No `v1` tag exists yet (pre-release). Until one is published, pin to `@main`
> or an exact commit SHA.

## Development

The gate is dependency-free Node (`index.mjs` + pure helpers in `lib.mjs`).
Unit tests use Node's built-in test runner — no install needed:

```bash
npm run test:gate
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs `actionlint`
(YAML + embedded-bash shellcheck), `yamllint`, and the gate unit tests on every
PR.

## License

Licensed under the [Apache License 2.0](LICENSE).
