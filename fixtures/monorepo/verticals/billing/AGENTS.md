# The billing vertical

It has no database.
Read the root `AGENTS.md` first: its rules hold here.

- **Architecture: DDD layered.** `ArchitectureTest` keeps each layer to what it may use, and
  `ModulithTest` keeps one capability to the public API of another
  ([Architecture](https://guides.pyahu.io/guides/architecture/#arch-ddd-layered)).
- **Service: `service/`.** Its code, its image (`Dockerfile`), its manifests (`deploy/`) and its smoke test
  (`ci/smoke.sh`). Its local dependencies are in the root `pyahu.yaml`.
- **gRPC contract: `api/src/main/proto/io/pyahu/fixture/billing/v1/ping_service.proto`.** Change it first: the build generates the base classes the
  gRPC services implement, in `io.pyahu.fixture.api.billing.v1`, and the stubs other verticals call. CI runs `buf lint`,
  `buf format` and `buf breaking` on it ([Protobuf contracts](https://guides.pyahu.io/guides/protobuf-contracts/)).
- **Never depend on another vertical** other than through its `api` project.

`ping` is the sample capability. It shows the shape of one: add yours as a package beside it, then remove it.

```sh
./gradlew :billing:test             # the fast tests
./gradlew :billing:integrationTest  # the tests tagged integration; they need Docker
./gradlew :billing:build            # every gate, the jar and the SBOM
./gradlew :billing:bootRun          # on port 8110, gRPC on 8112, debugger on 8113, after pyahu up at the root
mise run dev:billing                # the stack, then billing with a restart on every compile, from the root
```
