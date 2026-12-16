package io.pyahu.start.generation.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class MonorepoRequestTest {

    private static MonorepoRequest of(String verticals) {
        return MonorepoRequest.of(Map.of("layout", "monorepo", "name", "shop", "verticals", verticals));
    }

    private static String errorsOf(String verticals) {
        try {
            of(verticals);
        } catch (InvalidProjectRequest e) {
            return e.errors().toString();
        }
        throw new AssertionError("accepted " + verticals);
    }

    @Test
    void eachVerticalHasItsStyleDatabaseApiAndPorts() {
        MonorepoRequest r = of("orders:hexagonal:postgres:rest+grpc,billing:ddd-layered");

        assertThat(r.verticals())
                .containsExactly(
                        new Vertical(
                                "orders",
                                Architecture.HEXAGONAL,
                                Database.POSTGRES,
                                EnumSet.of(Api.GRPC, Api.REST),
                                8110),
                        new Vertical("billing", Architecture.DDD_LAYERED, Database.NONE, EnumSet.of(Api.GRPC), 8120));
        assertThat(r.service(r.verticals().get(1)).packageName()).isEqualTo("com.example.billing");
        assertThat(r.verticals().get(1).grpcPort()).isEqualTo(8122);
        assertThat(r.options()).containsEntry("api", List.of("grpc", "rest"));
    }

    @Test
    void aVerticalServesGrpcUnlessItAsksForRest() {
        assertThat(of("orders:hexagonal:none:rest")
                        .service(of("orders:hexagonal:none:rest").verticals().get(0))
                        .api())
                .containsExactly(Api.REST);
        assertThat(errorsOf("orders:hexagonal:none:soap")).contains("api must be grpc, rest or grpc+rest");
        // A query string or a form sends an unescaped + as a space.
        assertThat(of("orders:hexagonal:none:grpc rest").verticals().get(0).api())
                .containsExactlyInAnyOrder(Api.GRPC, Api.REST);
        assertThat(errorsOf("orders:hexagonal:none:grpc:extra")).contains("must match");
    }

    @Test
    void aNameTheBuildUsesForContractsOrLibrariesIsReserved() {
        assertThat(errorsOf("orders,orders-api")).contains("orders-api: a reserved name");
        assertThat(errorsOf("lib-money")).contains("lib-money: a reserved name");
        assertThat(errorsOf("api")).contains("api: a reserved name");
    }

    /** One pyahu.yaml starts every vertical's dependencies, so Docker Compose and over-long names are refused. */
    @Test
    void thePlatformStartsItsDependenciesWithPyahu() {
        assertThatThrownBy(() ->
                        MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "local", "compose")))
                .isInstanceOfSatisfying(
                        InvalidProjectRequest.class,
                        e -> assertThat(e.errors())
                                .extracting(FieldError::field)
                                .containsExactly("local"));
        assertThatThrownBy(() ->
                        MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "name", "a".repeat(49))))
                .isInstanceOfSatisfying(
                        InvalidProjectRequest.class,
                        e -> assertThat(e.errors())
                                .extracting(FieldError::field)
                                .containsExactly("name"));
        assertThat(MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "name", "a".repeat(48)))
                        .name())
                .hasSize(48);
    }

    /** The delivery options wait for a monorepo team that needs them (ADR 0010); the default is accepted. */
    @Test
    void theDeliveryOptionsAreForOneService() {
        assertThatThrownBy(
                        () -> MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "deploy", "helm")))
                .isInstanceOfSatisfying(
                        InvalidProjectRequest.class,
                        e -> assertThat(e.errors())
                                .extracting(FieldError::message)
                                .containsExactly("only for a project of one service (layout=single)"));
        assertThat(MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "deploy", " "))
                        .options())
                .containsEntry("deploy", "kustomize");
    }

    @Test
    void theApiOfOneServiceIsSetPerVertical() {
        assertThatThrownBy(() -> MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "api", "rest")))
                .isInstanceOfSatisfying(
                        InvalidProjectRequest.class,
                        e -> assertThat(e.errors())
                                .extracting(FieldError::field)
                                .containsExactly("api"));
    }

    @Test
    void twoNamesWithOnePackageAreRefused() {
        assertThat(errorsOf("order-history,orderhistory")).contains("orderhistory: listed twice, or the same package");
    }

    @Test
    void eachNameKeepsTheRuleOfAProjectName() {
        assertThat(errorsOf("a".repeat(51))).contains("at most 50 characters");
        assertThat(errorsOf("orders:onion")).contains("architecture must be one of");
    }

    @Test
    void theOptionsOfOneServiceAreRefused() {
        assertThatThrownBy(() ->
                        MonorepoRequest.of(Map.of("layout", "monorepo", "verticals", "orders", "database", "postgres")))
                .isInstanceOf(InvalidProjectRequest.class)
                .hasMessageContaining("database");
    }

    @Test
    void webAppsRequireOidcAndUniqueDeclaredNonReservedVerticals() {
        var request = MonorepoRequest.of(
                Map.of("auth", "oidc", "verticals", "orders,billing,stock", "webVerticals", "orders,billing"));
        assertThat(request.webVerticals()).containsExactlyInAnyOrder("orders", "billing");
        assertThat(request.options()).containsEntry("frontend", "nextjs");
        assertThat(of("account,orders").webVerticals()).isEmpty();
        for (String selection :
                List.of("stock", "orders,orders", "orders,", "../orders", "login", "account", "portal")) {
            assertThatThrownBy(() -> MonorepoRequest.of(Map.of(
                            "auth", "oidc", "verticals", "orders,login,account,portal", "webVerticals", selection)))
                    .isInstanceOf(InvalidProjectRequest.class)
                    .hasMessageContaining("webVerticals");
        }
        assertThatThrownBy(() -> MonorepoRequest.of(Map.of("verticals", "orders", "webVerticals", "orders")))
                .isInstanceOf(InvalidProjectRequest.class)
                .hasMessageContaining("oidc");
        assertThatThrownBy(() -> ProjectRequest.of(Map.of("webVerticals", "orders")))
                .isInstanceOf(InvalidProjectRequest.class)
                .hasMessageContaining("monorepo");
    }
}
