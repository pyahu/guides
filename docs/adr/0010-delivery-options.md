# 10. The generator delivers with Helm or Azure Pipelines when asked

Date: 2026-12-11, amended the same day (how tasks are pinned). Status: accepted. Owner: Pyahu (Terson Rigaud).

## Context

ADR 0002 froze the generator until teams showed they needed more. Every project gets Kustomize manifests (a base, a
`dev` and a `prod` overlay, `deploy/apply.sh`) and a GitHub Actions workflow. A service Pyahu starts now runs on AKS
with its pipeline in Azure DevOps, and teams on Azure often ship with Helm: Microsoft's own generator for AKS, Draft,
asks for Helm, Kustomize or plain manifests before it writes anything (https://learn.microsoft.com/azure/aks/draft).
Such a team rewrites `deploy/` and the CI file on day one, without the checks the generated ones carry.

The guides already describe both tools: the Kubernetes manifests guide covers Helm in steps 1, 4, 5 and 8. The CI
pipelines guide is written for GitHub Actions.

Both choices change how a project is delivered, not what it is: the code, the image, the probes, the database roles
and the tokens stay the same.

## Decision

- **Two options for a project of one service:** `deploy=kustomize` (default) or `helm`, and `ci=github` (default)
  or `azure-devops`. Each takes one value. Without them a project is byte for byte what the generator gave before
  this ADR, and a test keeps it so.
- **The chart renders what the overlays render.** `deploy/chart/` has a `values.yaml` free of any environment,
  `values-dev.yaml` and `values-prod.yaml` (and `values-local.yaml` with the Pyahu CLI), a `values.schema.json` with
  `additionalProperties: false`, a `checksum/config` annotation in place of the hashed ConfigMap name and
  `image.digest` for production (Kubernetes manifests guide, steps 4, 5 and 8). The migration Job is a
  `pre-install,pre-upgrade` hook, so a failed migration stops the upgrade before the Deployment changes, as
  `deploy/apply.sh` does today (database guide, step 6). The chart does not own its namespace; `deploy/apply.sh`
  keeps its arguments, applies the namespace with its Pod Security labels, checks the Secrets and runs
  `helm upgrade --install --wait`. The Start workflow renders both tools for every combination and fails on any
  difference not listed with its reason.
- **The Azure pipeline runs the steps of the GitHub workflow:** the same scripts and the same images pinned by
  digest, in a `ci` stage. It uses a built-in task only where a script cannot do the job (cache, artifacts, test
  results, registry login), by major version: a task cannot be pinned to its content, and a full version the
  organization does not have fails the run, which nothing outside an organization can check
  (https://learn.microsoft.com/azure/devops/pipelines/process/tasks). A `publish` stage pushes the image the `ci`
  stage tested when the variables naming the registry and its service connection are set. What the pipeline cannot
  do the way the GitHub workflow does is listed in the CI pipelines guide.
- **Without an Azure DevOps organisation,** CI validates the pipeline against the schema Azure DevOps serves for YAML
  pipelines, kept in this repository with its source, and runs its steps on the runner as it runs the GitHub workflow
  (`cmd/runworkflow`). A test keeps each Azure step's script equal to its GitHub twin.
- **Helm is a pinned download** checked against its checksum, like the generated workflow's other tools, and joins
  `data/versions.yaml` at the next baseline.
- **Still frozen:**
  - the 16 combinations and the choices of API and local stack (ADRs 0005 to 0007);
  - one baseline, with no choice of Java or Spring Boot version;
  - a monorepo keeps Kustomize and GitHub Actions until a monorepo team needs otherwise;
  - the Initializer's own service keeps both (`services/start/drift.yaml`);
  - no other CI system or deployment tool: plain YAML, GitLab CI, Jenkins, Argo CD or Flux objects;
  - no cloud-specific option such as Entra ID, ACR, Key Vault or Workload Identity; the generic OIDC covers Entra ID;
  - no step that deploys to a cluster, as the GitHub workflow has none, and no published chart.
- **The bar for the next option** stays ADR 0002's: a team that needs it and a Start workflow test that proves it.

## Consequences

- Every manifest change is made twice, in `templates/base/deploy/` and in the chart. The equivalence check catches a
  miss, not the cost.
- The Start workflow adds five rows that pair every value of each new option with every value of every other option
  at least once, instead of multiplying its matrix by four. The unit tests still render all 384 combinations.
- Publishing on Azure is not run by CI beyond its script against a local registry; the first run in a real
  organisation is recorded here.
- Renovate leaves Azure Pipelines tasks alone by default, since it cannot know which task versions an organisation
  has; the pipeline keeps its tasks to four and runs everything else in images pinned by digest.
- Checklist items CI-01 to CI-04 apply to GitHub Actions; Azure Pipelines gets its own items.
