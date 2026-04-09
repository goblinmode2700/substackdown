# Packaging Model: dbt-style separation

## The idea

substackdown (the tool) = installed dependency, like dbt-core
user's repo = just their .sub files, frontmatter, manifest, config

Users should never commit compiled output or substackdown source code.
They `npm install -g substackdown` (or add it as a devDependency),
then their repo is purely content + config:

```
my-newsletter/
  .substackdown/
    config.json        # which publication, auth ref
    manifest.json      # tracked article state (auto-managed)
    logs.jsonl         # push/pull/publish history
  posts/
    welcome.sub
    my-take-on-x.sub
    paid/
      deep-dive.sub
  .gitignore           # ignore .substackdown/config.json (has SID)
  package.json         # optional, just has substackdown as devDep
```

## What gets committed

- .sub files (the writing)
- .substackdown/manifest.json (deployment state — like terraform.tfstate but for posts)
- .gitignore

## What does NOT get committed

- .substackdown/config.json (has auth SID — secret)
- Any compiled ProseMirror JSON output
- The substackdown source code itself

## How this works in practice

```bash
# One-time setup
npm install -g substackdown
mkdir my-newsletter && cd my-newsletter
substackdown init          # creates .substackdown/, .gitignore
substackdown auth add https://mypub.substack.com <sid>
git init && git add . && git commit -m "init"

# Daily workflow
vim posts/new-idea.sub     # write in .sub
substackdown preview posts/new-idea.sub  # local preview
substackdown push posts/new-idea.sub     # sync to Substack as draft
substackdown publish posts/new-idea.sub  # go live
git add . && git commit -m "publish new-idea"

# CI/CD possibility
# GitHub Action: on push to main, auto-push changed .sub files to Substack
```

## The dbt analogy

| dbt | substackdown |
|-----|-------------|
| dbt-core (pip install) | substackdown (npm install) |
| .sql model files | .sub post files |
| dbt_project.yml | .substackdown/config.json |
| profiles.yml (secret, not committed) | config.json SID (secret, not committed) |
| target/ (compiled, gitignored) | no compiled output needed at all |
| dbt run | substackdown push |
| dbt docs | substackdown preview |

## TODO to make this real

- `substackdown init` should scaffold the repo structure + .gitignore
- Config should support env var for SID: `SUBSTACKDOWN_SID` (for CI)
- Maybe a `substackdown.json` or `.substackdownrc` at repo root for non-secret config
- Consider `substackdown deploy` as a single command: push all dirty → publish all scheduled
- npx support: `npx substackdown push` without global install
