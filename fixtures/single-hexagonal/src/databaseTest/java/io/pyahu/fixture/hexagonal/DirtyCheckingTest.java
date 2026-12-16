package io.pyahu.fixture.hexagonal;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import java.sql.DriverManager;
import org.hibernate.cfg.Configuration;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

@Testcontainers
class DirtyCheckingTest {
    @Container
    static final PostgreSQLContainer postgres =
            new PostgreSQLContainer(DockerImageName.parse(System.getProperty("postgres.image")));

    @Entity(name = "counter")
    static class Counter {
        @Id
        int id;

        int total;
    }

    @Test
    void committingAManagedChangeUpdatesTheRowWithoutSave() throws Exception {
        try (var connection = DriverManager.getConnection(
                        postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
                var sql = connection.createStatement()) {
            sql.execute("CREATE TABLE counter (id integer primary key, total integer not null)");
            sql.execute("INSERT INTO counter VALUES (1, 10)");
            try (var factory = new Configuration()
                    .addAnnotatedClass(Counter.class)
                    .setProperty("jakarta.persistence.jdbc.url", postgres.getJdbcUrl())
                    .setProperty("jakarta.persistence.jdbc.user", postgres.getUsername())
                    .setProperty("jakarta.persistence.jdbc.password", postgres.getPassword())
                    .setProperty("hibernate.hbm2ddl.auto", "validate")
                    .buildSessionFactory()) {
                factory.inTransaction(session -> session.find(Counter.class, 1).total++);
            }
            try (var row = sql.executeQuery("SELECT total FROM counter WHERE id = 1")) {
                assertThat(row.next()).isTrue();
                assertThat(row.getInt(1)).isEqualTo(11);
            }
        }
    }
}
