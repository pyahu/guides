package io.pyahu.start.generation.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import java.util.Map;
import org.junit.jupiter.api.Test;

class ProjectRequestTest {

    @Test
    void fillsInTheDefaults() {
        ProjectRequest r = ProjectRequest.of(Map.of());
        assertThat(r.name()).isEqualTo("demo");
        assertThat(r.group()).isEqualTo("com.example");
        assertThat(r.packageName()).isEqualTo("com.example.demo");
        assertThat(r.architecture()).isEqualTo(Architecture.HEXAGONAL);
        assertThat(r.packagePath()).isEqualTo("com/example/demo");
    }

    @Test
    void servesGrpcByDefaultAndRestWhenAsked() {
        assertThat(ProjectRequest.of(Map.of()).api()).containsExactly(Api.GRPC);
        assertThat(ProjectRequest.of(Map.of("api", "rest")).api()).containsExactly(Api.REST);
        // A form or a query string turns an unescaped + into a space.
        assertThat(ProjectRequest.of(Map.of("api", "grpc rest")).api()).containsExactlyInAnyOrder(Api.GRPC, Api.REST);
        InvalidProjectRequest e =
                catchThrowableOfType(InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("api", "soap")));
        assertThat(e.errors()).extracting(FieldError::field).containsExactly("api");
    }

    @Test
    void deploysWithKustomizeByDefaultAndHelmWhenAsked() {
        ProjectRequest byDefault = ProjectRequest.of(Map.of());
        assertThat(byDefault.deploy()).isEqualTo(Deploy.KUSTOMIZE);
        assertThat(byDefault.helm()).isFalse();
        assertThat(byDefault.options()).containsEntry("deploy", "kustomize");
        assertThat(ProjectRequest.of(Map.of("deploy", "")).deploy()).isEqualTo(Deploy.KUSTOMIZE);
        ProjectRequest helm = ProjectRequest.of(Map.of("deploy", "helm"));
        assertThat(helm.helm()).isTrue();
        assertThat(helm.options()).containsEntry("deploy", "helm");
        // One tool per project: a list is not a choice.
        InvalidProjectRequest e = catchThrowableOfType(
                InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("deploy", "kustomize+helm")));
        assertThat(e.errors()).extracting(FieldError::field).containsExactly("deploy");
    }

    @Test
    void theGrpcContractStaysOutsideTheServicePackage() {
        assertThat(catchThrowableOfType(InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("name", "api")))
                        .errors())
                .extracting(FieldError::field)
                .containsExactly("name");
        assertThat(catchThrowableOfType(
                                InvalidProjectRequest.class,
                                () -> ProjectRequest.of(Map.of("name", "orders", "package", "com.example")))
                        .errors())
                .extracting(FieldError::field)
                .containsExactly("package");
        // REST has no generated contract package, so the same names are fine.
        assertThat(ProjectRequest.of(Map.of("name", "api", "api", "rest")).packageName())
                .isEqualTo("com.example.api");
    }

    @Test
    void blankCountsAsAbsentAndThePackageDropsHyphens() {
        ProjectRequest r = ProjectRequest.of(Map.of(
                "name",
                "order-history",
                "group",
                "io.acme",
                "package",
                " ",
                "description",
                "",
                "architecture",
                "ddd-layered"));
        assertThat(r.packageName()).isEqualTo("io.acme.orderhistory");
        assertThat(r.architecture()).isEqualTo(Architecture.DDD_LAYERED);
    }

    /** The Pyahu CLI takes a stack name of at most 48 characters; Docker Compose has no such limit here. */
    @Test
    void thePyahuStackNameFitsTheCli() {
        String fits = "a".repeat(48);
        String longer = "a".repeat(49);
        assertThat(ProjectRequest.of(Map.of("name", fits)).pyahu()).isTrue();
        assertThat(catchThrowableOfType(InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("name", longer)))
                        .errors())
                .singleElement()
                .satisfies(e -> assertThat(e.field()).isEqualTo("name"));
        assertThat(ProjectRequest.of(Map.of("name", longer, "local", "compose")).pyahu())
                .isFalse();
    }

    @Test
    void reportsEveryRejectedFieldAtOnce() {
        InvalidProjectRequest e = catchThrowableOfType(
                InvalidProjectRequest.class,
                () -> ProjectRequest.of(Map.of(
                        "name",
                        "Orders",
                        "group",
                        "com.Example",
                        "package",
                        "com.example.class",
                        "description",
                        "a \"quote\"",
                        "architecture",
                        "onion")));
        assertThat(e.errors())
                .extracting(FieldError::field)
                .containsExactly("name", "group", "package", "description", "architecture");
    }

    @Test
    void rejectsJavaKeywordsInPackages() {
        InvalidProjectRequest e = catchThrowableOfType(
                InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("name", "demo", "group", "com.new")));
        assertThat(e.errors()).containsExactly(new FieldError("group", "'new' is a Java keyword"));
    }

    @Test
    void aDerivedPackageDoesNotRepeatTheNameError() {
        InvalidProjectRequest e =
                catchThrowableOfType(InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("name", "Bad Name")));
        assertThat(e.errors()).extracting(FieldError::field).containsExactly("name");
    }

    @Test
    void rejectsValuesThatAreTooLong() {
        InvalidProjectRequest e = catchThrowableOfType(
                InvalidProjectRequest.class, () -> ProjectRequest.of(Map.of("name", "a".repeat(51))));
        assertThat(e.errors()).containsExactly(new FieldError("name", "at most 50 characters"));
    }
}
