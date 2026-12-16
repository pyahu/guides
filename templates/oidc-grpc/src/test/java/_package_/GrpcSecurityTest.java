package [[packageName]];

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.BDDMockito.given;

import [[grpcPackage]].PingRequest;
import [[grpcPackage]].PingServiceGrpc;
import [[packageName]].config.GrpcSecurityConfig;
[[#webService]]
import [[packageName]].config.ProjectAccess;
[[/webService]]
import io.grpc.Metadata;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.health.v1.HealthCheckRequest;
import io.grpc.health.v1.HealthGrpc;
import io.grpc.stub.MetadataUtils;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.grpc.test.autoconfigure.AutoConfigureTestGrpcTransport;
import org.springframework.boot.test.context.SpringBootTest;
[[#postgres]]
import org.springframework.context.annotation.Import;
[[/postgres]]
import org.springframework.grpc.client.ImportGrpcClients;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * The gRPC rules of {@link GrpcSecurityConfig}, through the whole application: the health check needs no token, a
 * call without one is refused and a valid token gets in (gRPC services guide, step 4).
 */
[[^postgres]]
@SpringBootTest
[[/postgres]]
[[#postgres]]
@SpringBootTest(properties = "spring.liquibase.enabled=true")
@Import(Postgres.class)
[[/postgres]]
@AutoConfigureTestGrpcTransport
@ImportGrpcClients(types = {PingServiceGrpc.PingServiceBlockingStub.class, HealthGrpc.HealthBlockingStub.class})
@Tag("integration")
class GrpcSecurityTest {

    @Autowired
    PingServiceGrpc.PingServiceBlockingStub ping;

    @Autowired
    HealthGrpc.HealthBlockingStub health;

    @MockitoBean
    JwtDecoder tokens;
[[#webService]]

    @MockitoBean
    ProjectAccess access;
[[/webService]]

    @Test
    void theHealthCheckNeedsNoToken() {
        assertThat(health.check(HealthCheckRequest.getDefaultInstance()).getStatus())
                .isNotNull();
    }

    @Test
    void aCallWithoutATokenIsRefused() {
        assertThatThrownBy(() -> ping.ping(PingRequest.getDefaultInstance()))
                .isInstanceOfSatisfying(
                        StatusRuntimeException.class,
                        e -> assertThat(e.getStatus().getCode()).isEqualTo(Status.Code.UNAUTHENTICATED));
    }

    @Test
    void aValidTokenGetsIn() {
        given(tokens.decode("valid"))
                .willReturn(Jwt.withTokenValue("valid")
                        .header("alg", "RS256")
                        .subject("ci-user")
                        .build());
        Metadata headers = new Metadata();
        headers.put(Metadata.Key.of("authorization", Metadata.ASCII_STRING_MARSHALLER), "Bearer valid");

[[#webService]]
        assertThatThrownBy(() -> ping.withInterceptors(MetadataUtils.newAttachHeadersInterceptor(headers))
                        .ping(PingRequest.getDefaultInstance()))
                .isInstanceOfSatisfying(
                        StatusRuntimeException.class,
                        e -> assertThat(e.getStatus().getCode()).isEqualTo(Status.Code.PERMISSION_DENIED));
        given(access.permits(org.mockito.ArgumentMatchers.any(Jwt.class))).willReturn(true);
[[/webService]]
        String message = ping.withInterceptors(MetadataUtils.newAttachHeadersInterceptor(headers))
                .ping(PingRequest.getDefaultInstance())
                .getMessage();

        assertThat(message).isEqualTo("pong");
    }
}
