// The [[name]] vertical. The conventions are in build-logic; this file adds what this vertical uses (monorepo
// guide, step 5).
plugins {
    id("platform.service")
}

dependencies {
[[verticalDependencies]]
}

// On the laptop each vertical has its own ports, so several run side by side (monorepo guide, step 8).
[[#postgres]]
// It connects as the runtime role and migrates on start as the migration role: the two roles of production, which
// db/roles.sql creates in the database of pyahu.yaml (database guide, steps 4 and 5).
[[/postgres]]
[[#grpc]]
// gRPC listens on its own port, with reflection on so grpcurl can list the methods (gRPC services guide, step 8).
[[/grpc]]
tasks.bootRun {
[[#webService]]
    // Read only the resource owner's organization. Client secrets stay with the portal.
    val oidc = isolated.rootProject.projectDirectory.file(".env.oidc.local").asFile
    doFirst {
        if (oidc.isFile && "OIDC_ORGANIZATION_ID" !in environment) {
            oidc.useLines { lines ->
                lines.firstOrNull { it.startsWith("OIDC_ORGANIZATION_ID=") }?.let {
                    environment("OIDC_ORGANIZATION_ID", it.substringAfter('=').trim('\''))
                }
            }
        }
    }
[[/webService]]
    // A debugger attaches on localhost:[[debugPort]] (local development guide, step 9).
    debugOptions { port = [[debugPort]] }
    args(
[[#postgres]]
        "--spring.liquibase.enabled=true",
[[/postgres]]
        "--server.port=[[port]]",
        "--management.server.port=[[managementPort]]",
[[#grpc]]
        "--spring.grpc.server.port=[[grpcPort]]",
        "--spring.grpc.server.reflection.enabled=true",
[[/grpc]]
    )
[[#postgres]]
    environment("SPRING_DATASOURCE_USERNAME", "[[dbName]]_app")
    environment("SPRING_DATASOURCE_PASSWORD", "local")
    environment("SPRING_LIQUIBASE_USER", "[[dbName]]_migrator")
    environment("SPRING_LIQUIBASE_PASSWORD", "local")
[[/postgres]]
}
