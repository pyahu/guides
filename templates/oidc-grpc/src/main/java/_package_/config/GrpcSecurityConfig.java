package [[packageName]].config;

import [[grpcPackage]].PingServiceGrpc;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.grpc.server.GlobalServerInterceptor;
import org.springframework.grpc.server.security.AuthenticationProcessInterceptor;
import org.springframework.grpc.server.security.GrpcSecurity;

/**
 * The gRPC rules: tokens for this API only, a rule for every method, the grpc.* services (health and reflection)
 * open for the probes and every other call denied (gRPC services guide, step 4). Without this bean Spring Boot asks
 * a token of every call, Kubernetes' health checks included. The migration Job runs without the gRPC server, so
 * without these rules.
 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnBooleanProperty(name = "spring.grpc.server.enabled", matchIfMissing = true)
public class GrpcSecurityConfig {

    @Bean
    @GlobalServerInterceptor
    AuthenticationProcessInterceptor grpcAuthorization(GrpcSecurity grpc[[#webService]], ProjectAccess access[[/webService]]) throws Exception {
        return grpc.authorizeRequests(requests -> {
[[^webService]]
                    // Any valid token may ping. Check a scope or a role on real methods.
[[/webService]]
                    // The generated stub knows the full method name, so a renamed method cannot slip past the rule.
                    requests.methods(PingServiceGrpc.getPingMethod().getFullMethodName())
[[#webService]]
                            .hasAuthority("app.operator");
[[/webService]]
[[^webService]]
                            .authenticated();
[[/webService]]
                    requests.methods("grpc.*/*").permitAll();
                    requests.allRequests().denyAll();
                })
[[#webService]]
                .oauth2ResourceServer(server ->
                        server.jwt(jwt -> jwt.jwtAuthenticationConverter(SecurityConfig.authentication(access))))
[[/webService]]
[[^webService]]
                .oauth2ResourceServer(
                        server -> server.jwt(jwt -> jwt.jwtAuthenticationConverter(SecurityConfig.authentication())))
[[/webService]]
                .build();
    }
}
