package [[packageName]].config;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.springframework.security.oauth2.jwt.Jwt;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

/** Check the current ZITADEL grant after Spring verifies the bearer token. */
public final class ProjectAccess {

    // Leave room for the service to respond within the portal's 2500 ms REST and gRPC deadlines.
    private static final Duration TIMEOUT = Duration.ofMillis(2000);
    private final HttpClient client =
            HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final JsonMapper json = JsonMapper.builder().build();
    private final URI endpoint;
    private final String claim;
    private final String organization;

    ProjectAccess(URI endpoint, String project, String organization) {
        this.endpoint = endpoint;
        this.claim = "urn:zitadel:iam:org:project:" + project + ":roles";
        this.organization = organization;
    }

    public boolean permits(Jwt jwt) {
        String subject = jwt.getSubject();
        if (organization.isBlank() || subject == null || subject.isBlank()) {
            return false;
        }
        var request = HttpRequest.newBuilder(endpoint)
                .timeout(TIMEOUT)
                .header("Authorization", "Bearer " + jwt.getTokenValue())
                .header("Accept", "application/json")
                .build();
        try {
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                return false;
            }
            var user = json.readTree(response.body());
            var domain = user.path(claim).path("[[name]].operator").path(organization);
            return subject.equals(user.path("sub").stringValue())
                    && domain.isString()
                    && !domain.asString().isBlank();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        } catch (IOException | JacksonException unavailable) {
            return false;
        }
    }
}
