# The [[name]] vertical

[[#postgres]]
It keeps its data in its own PostgreSQL database; the migration Job owns the schema and `DatabaseRolesTest`
checks what each role may do.
[[/postgres]]
[[^postgres]]
It has no database.
[[/postgres]]
Read the root `AGENTS.md` first: its rules hold here.

- **Architecture: [[architectureTitle]].** `ArchitectureTest` keeps each layer to what it may use, and
  `ModulithTest` keeps one capability to the public API of another
  ([Architecture]([[architectureGuide]])).
- **Service: `service/`.** Its code, its image (`Dockerfile`), its manifests (`deploy/`) and its smoke test
  (`ci/smoke.sh`). Its local dependencies are in the root `pyahu.yaml`.
[[#grpc]]
- **gRPC contract: `api/src/main/proto/[[protoFile]]`.** Change it first: the build generates the base classes the
  gRPC services implement, in `[[grpcPackage]]`, and the stubs other verticals call. CI runs `buf lint`,
  `buf format` and `buf breaking` on it ([Protobuf contracts](https://guides.pyahu.io/guides/protobuf-contracts/)).
[[/grpc]]
[[#rest]]
- **REST contract: `api/src/main/openapi/[[name]].yaml`.** Change it first: the build generates the interfaces the
  controllers implement, in `[[apiPackage]]`, and other verticals call the same interfaces.
[[/rest]]
- **Never depend on another vertical** other than through its `api` project.

`ping` is the sample capability. It shows the shape of one: add yours as a package beside it, then remove it.

```sh
./gradlew :[[name]]:test             # the fast tests
./gradlew :[[name]]:integrationTest  # the tests tagged integration; they need Docker
./gradlew :[[name]]:build            # every gate, the jar and the SBOM
./gradlew :[[name]]:bootRun          # on port [[port]][[#grpc]], gRPC on [[grpcPort]][[/grpc]], debugger on [[debugPort]], after pyahu up at the root
mise run dev:[[name]]                # the stack, then [[name]] with a restart on every compile, from the root
```
